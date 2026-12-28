import 'server-only'
import { createHash } from 'crypto'
import { existsSync, promises as fs, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { BlobPreconditionFailedError, del, get, head, issueSignedToken, presignUrl, put } from '@vercel/blob'
import type { ScheduleItem } from './types'

// The schedule lives in the same private Vercel Blob store as the flyers and posts.
//   schedule/queue.json            every scheduled item (one small file, read once per timer tick)
//   schedule/media/<id>/<n>.<ext>  the images and videos to post
//   schedule/secrets/<name>.json   sign-in tokens for YouTube and TikTok (never sent to the browser)

const QUEUE = 'schedule/queue.json'

// Local testing only (MOCK_CLOUD=1): a temp folder instead of Vercel Blob.
const MOCK = process.env.MOCK_CLOUD === '1'
const mockFile = (p: string) => path.join(process.env.TMPDIR || tmpdir(), 'boss-schedule', p)
async function mockWrite(p: string, data: string) {
  await fs.mkdir(path.dirname(mockFile(p)), { recursive: true })
  await fs.writeFile(mockFile(p), data)
}

export const blobReady = () => MOCK || Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)

export class ScheduleError extends Error {
  status: number
  constructor(message: string, status = 500) {
    super(message)
    this.status = status
  }
}

/**
 * Storage compresses larger files on the way out and marks their version tag "weak" (W/"…").
 * A weak tag never matches when saving, so ask for the file uncompressed and drop the mark.
 */
const PLAIN = { 'accept-encoding': 'identity' }
const strong = (etag: string) => etag.replace(/^W\//, '')

async function readJson<T>(pathname: string): Promise<{ data: T; etag: string } | null> {
  if (MOCK) {
    const buf = await fs.readFile(mockFile(pathname)).catch(() => null)
    return buf ? { data: JSON.parse(buf.toString()) as T, etag: createHash('md5').update(buf).digest('hex') } : null
  }
  // null only when the file isn't there yet. A storage failure must not look like an empty calendar.
  const r = await get(pathname, { access: 'private', useCache: false, headers: PLAIN })
  if (!r || r.statusCode !== 200) return null
  return { data: JSON.parse(await new Response(r.stream).text()) as T, etag: strong(r.blob.etag) }
}

export async function loadQueue(): Promise<{ items: ScheduleItem[]; etag: string | null }> {
  const r = await readJson<{ items: ScheduleItem[] }>(QUEUE)
  return { items: r?.data.items ?? [], etag: r?.etag ?? null }
}

async function saveQueue(items: ScheduleItem[], etag: string | null) {
  if (MOCK) {
    // Same rule as the real store: refuse the write if someone else wrote first.
    await fs.mkdir(path.dirname(mockFile(QUEUE)), { recursive: true })
    const now = existsSync(mockFile(QUEUE)) ? createHash('md5').update(readFileSync(mockFile(QUEUE))).digest('hex') : null
    if (now !== etag) throw new Error('precondition failed')
    writeFileSync(mockFile(QUEUE), JSON.stringify({ items }))
    return
  }
  await put(QUEUE, JSON.stringify({ items }), {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
    cacheControlMaxAge: 60,
    ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
  })
}

/**
 * Change the queue safely: reads the latest copy, applies the change and writes it back only if nobody
 * else wrote in between (retries a few times). Returns whatever the change function returns.
 */
export async function updateQueue<T>(change: (items: ScheduleItem[]) => T | Promise<T>): Promise<T> {
  let last = ''
  for (let attempt = 0; attempt < 6; attempt++) {
    // After a refusal, take the version tag from the storage service itself. It's read before the
    // contents, so if someone saves in between, our save is refused rather than undoing theirs.
    const sure = attempt && !MOCK ? (await head(QUEUE).catch(() => null))?.etag : undefined
    const { items, etag: read } = await loadQueue()
    const etag = sure || read
    const before = JSON.stringify(items)
    const result = await change(items)
    if (JSON.stringify(items) === before) return result // nothing changed: don't spend a write
    try {
      await saveQueue(items, etag)
      return result
    } catch (e) {
      const conflict = e instanceof BlobPreconditionFailedError || (e instanceof Error && /precondition|already exists/i.test(e.message))
      if (!conflict) throw e
      last = `${e instanceof Error ? e.message : e} read=${read} head=${sure}`
      await new Promise((r) => setTimeout(r, 150 + Math.random() * 300))
    }
  }
  console.error('schedule: save refused every time:', last)
  throw new ScheduleError('The calendar couldn’t be saved. Try again in a moment.', 409)
}

/** Of these files, the ones no post on the calendar uses any more: a duplicate shares its original's files. */
export function unusedFiles(items: ScheduleItem[], paths: string[]): string[] {
  const used = new Set(items.flatMap((it) => it.media.map((m) => m.path)))
  return [...new Set(paths)].filter((p) => !used.has(p))
}

/** Delete files when an item is removed (not critical if it fails). */
export async function deleteMedia(paths: string[]) {
  if (!paths.length) return
  try {
    if (MOCK) await Promise.all(paths.map((p) => fs.rm(mockFile(p), { force: true })))
    else await del(paths)
  } catch {
    // ignore
  }
}

/** A temporary link to a private file, so Instagram (or your phone) can download it. */
export async function mediaLink(pathname: string, minutes = 120): Promise<string> {
  if (MOCK) return `https://files.example/${pathname}`
  const validUntil = Date.now() + minutes * 60_000
  const token = await issueSignedToken({ pathname, operations: ['get'], validUntil })
  const { presignedUrl } = await presignUrl(token, { operation: 'get', pathname, access: 'private', validUntil })
  return presignedUrl
}

/** The file itself (for uploading to YouTube and TikTok). */
export async function mediaBytes(pathname: string): Promise<{ buf: Buffer; type: string }> {
  if (MOCK) return { buf: await fs.readFile(mockFile(pathname)), type: 'video/mp4' }
  const r = await get(pathname, { access: 'private', useCache: false })
  if (!r || r.statusCode !== 200) throw new Error('The video file is missing from storage.')
  const buf = Buffer.from(await new Response(r.stream).arrayBuffer())
  return { buf, type: r.blob.contentType || 'video/mp4' }
}

/** The file as a stream, passed on to the browser when the direct link won't open there. */
export async function mediaStream(pathname: string): Promise<BodyInit | null> {
  if (MOCK) return new Uint8Array(await fs.readFile(mockFile(pathname)))
  const r = await get(pathname, { access: 'private', useCache: false })
  return r && r.statusCode === 200 ? r.stream : null
}

/** Small shared files next to the calendar (results history, inbox notes). */
export async function loadFile<T>(name: string): Promise<T | null> {
  return (await readJson<T>(`schedule/${name}.json`))?.data ?? null
}

export async function saveFile(name: string, data: unknown) {
  if (MOCK) return mockWrite(`schedule/${name}.json`, JSON.stringify(data))
  await put(`schedule/${name}.json`, JSON.stringify(data), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60 })
}

export async function loadSecret<T>(name: string): Promise<T | null> {
  return (await readJson<T>(`schedule/secrets/${name}.json`))?.data ?? null
}

export async function saveSecret(name: string, data: unknown) {
  if (MOCK) return mockWrite(`schedule/secrets/${name}.json`, JSON.stringify(data))
  await put(`schedule/secrets/${name}.json`, JSON.stringify(data), {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 60,
  })
}
