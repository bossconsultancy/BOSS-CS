import 'server-only'
import { BlobPreconditionFailedError, del, get, issueSignedToken, presignUrl, put } from '@vercel/blob'
import type { ScheduleItem } from './types'

// The schedule lives in the same private Vercel Blob store as the flyers and posts.
//   schedule/queue.json            every scheduled item (one small file, read once per timer tick)
//   schedule/media/<id>/<n>.<ext>  the images and videos to post
//   schedule/secrets/<name>.json   sign-in tokens for YouTube and TikTok (never sent to the browser)

const QUEUE = 'schedule/queue.json'

export const blobReady = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)

export class ScheduleError extends Error {
  status: number
  constructor(message: string, status = 500) {
    super(message)
    this.status = status
  }
}

async function readJson<T>(pathname: string): Promise<{ data: T; etag: string } | null> {
  const r = await get(pathname, { access: 'private', useCache: false }).catch(() => null)
  if (!r || r.statusCode !== 200) return null
  return { data: JSON.parse(await new Response(r.stream).text()) as T, etag: r.blob.etag }
}

export async function loadQueue(): Promise<{ items: ScheduleItem[]; etag: string | null }> {
  const r = await readJson<{ items: ScheduleItem[] }>(QUEUE)
  return { items: r?.data.items ?? [], etag: r?.etag ?? null }
}

async function saveQueue(items: ScheduleItem[], etag: string | null) {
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
  for (let attempt = 0; attempt < 5; attempt++) {
    const { items, etag } = await loadQueue()
    const result = await change(items)
    try {
      await saveQueue(items, etag)
      return result
    } catch (e) {
      const conflict = e instanceof BlobPreconditionFailedError || (e instanceof Error && /precondition|already exists/i.test(e.message))
      if (!conflict) throw e
      await new Promise((r) => setTimeout(r, 150 + Math.random() * 300))
    }
  }
  throw new ScheduleError('The schedule is busy. Try again in a moment.', 409)
}

/** Delete files when an item is removed (not critical if it fails). */
export async function deleteMedia(paths: string[]) {
  if (!paths.length) return
  try {
    const urls: string[] = []
    for (const p of paths) {
      const r = await get(p, { access: 'private' }).catch(() => null)
      if (r?.blob?.url) urls.push(r.blob.url)
    }
    if (urls.length) await del(urls)
  } catch {
    // ignore
  }
}

/** A temporary link to a private file, so Instagram (or your phone) can download it. */
export async function mediaLink(pathname: string, minutes = 120): Promise<string> {
  const validUntil = Date.now() + minutes * 60_000
  const token = await issueSignedToken({ pathname, operations: ['get'], validUntil })
  const { presignedUrl } = await presignUrl(token, { operation: 'get', pathname, access: 'private', validUntil })
  return presignedUrl
}

/** The file itself (for uploading to YouTube and TikTok). */
export async function mediaBytes(pathname: string): Promise<{ buf: Buffer; type: string }> {
  const r = await get(pathname, { access: 'private', useCache: false })
  if (!r || r.statusCode !== 200) throw new Error('The video file is missing from storage.')
  const buf = Buffer.from(await new Response(r.stream).arrayBuffer())
  return { buf, type: r.blob.contentType || 'video/mp4' }
}

export async function loadSecret<T>(name: string): Promise<T | null> {
  return (await readJson<T>(`schedule/secrets/${name}.json`))?.data ?? null
}

export async function saveSecret(name: string, data: unknown) {
  await put(`schedule/secrets/${name}.json`, JSON.stringify(data), {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 60,
  })
}
