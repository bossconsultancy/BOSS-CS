'use client'

import { uploadPresigned } from '@vercel/blob/client'
import type { InstagramAccount, MediaFile, Platform, ScheduleItem, ScheduleState, Target } from '@/lib/schedule/types'

const KEY = 'boss.schedule.key'

export const getKey = () => {
  try {
    return localStorage.getItem(KEY) || ''
  } catch {
    return ''
  }
}
export const setKey = (k: string) => {
  try {
    if (k) localStorage.setItem(KEY, k)
    else localStorage.removeItem(KEY)
  } catch {
    // private mode
  }
}

export class ApiError extends Error {
  needKey: boolean
  setup: boolean
  constructor(message: string, needKey = false, setup = false) {
    super(message)
    this.needKey = needKey
    this.setup = setup
  }
}

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'x-schedule-key': getKey(), ...(init?.headers || {}) },
    cache: 'no-store',
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(json.error || `Error ${res.status}`, Boolean(json.needKey), Boolean(json.setup))
  return json as T
}

export const loadSchedule = () => call<ScheduleState>('/api/schedule')
/** What's already on Instagram in this period, posted from the site or not. */
export const loadHistory = (from: number, to: number) => call<{ items: ScheduleItem[]; missing: string[] }>(`/api/schedule/history?from=${from}&to=${to}`)
export const loadAccounts = () => call<{ accounts: InstagramAccount[] }>('/api/schedule/accounts').then((r) => r.accounts)
export const runNow = () => call<{ worked: { id: string; platform: string; result: string }[] }>('/api/schedule/run', { method: 'POST' })
export const action = <T = { item: ScheduleItem }>(body: Record<string, unknown>) => call<T>('/api/schedule', { method: 'POST', body: JSON.stringify(body) })
export const mediaUrl = (path: string) => call<{ url: string }>(`/api/schedule/media?path=${encodeURIComponent(path)}`).then((r) => r.url)

export function newId() {
  const a = new Uint8Array(8)
  crypto.getRandomValues(a)
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** A data: URL (like a finished post) as a File. */
export async function dataUrlToFile(url: string, name: string): Promise<File> {
  const blob = await (await fetch(url)).blob()
  return new File([blob], name, { type: blob.type || 'image/jpeg' })
}

/** Instagram only takes JPG photos: PNGs are redrawn as JPG (on a white background). */
async function asJpeg(file: File): Promise<File> {
  if (file.type === 'image/jpeg') return file
  const bmp = await createImageBitmap(file)
  const c = document.createElement('canvas')
  c.width = bmp.width
  c.height = bmp.height
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(bmp, 0, 0)
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.93))
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
}

/** A small preview picture for the calendar (from a photo, or the first second of a video). */
export async function makeThumb(file: File, at?: number): Promise<string | undefined> {
  try {
    let src: CanvasImageSource
    let w: number
    let h: number
    if (file.type.startsWith('video/')) {
      const v = document.createElement('video')
      v.muted = true
      v.playsInline = true
      v.preload = 'auto'
      v.src = URL.createObjectURL(file)
      await new Promise<void>((ok, bad) => {
        v.onloadeddata = () => ok()
        v.onerror = () => bad(new Error('video'))
      })
      v.currentTime = at ?? Math.min(1, (v.duration || 2) / 2)
      await new Promise<void>((ok) => (v.onseeked = () => ok()))
      src = v
      w = v.videoWidth
      h = v.videoHeight
    } else {
      const bmp = await createImageBitmap(file)
      src = bmp
      w = bmp.width
      h = bmp.height
    }
    const scale = 260 / Math.max(w, h)
    const c = document.createElement('canvas')
    c.width = Math.round(w * scale)
    c.height = Math.round(h * scale)
    c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.7)
  } catch {
    return undefined
  }
}

/** The library hides the site's own message ("Failed to retrieve…"), so ask the route for the real reason. */
async function uploadProblem(e: unknown, pathname: string): Promise<never> {
  const payload = { pathname, multipart: false, clientPayload: getKey() }
  const res = await fetch('/api/schedule/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'blob.generate-presigned-url', payload }) }).catch(() => null)
  const why = res && !res.ok ? ((await res.json().catch(() => ({}))) as { error?: string }).error : ''
  throw new Error(why ? `Upload didn’t work: ${why}` : `Upload didn’t work. Check your internet and try again. (${e instanceof Error ? e.message : 'unknown'})`)
}

/** Upload files straight from the browser to private storage. */
export async function uploadMedia(id: string, files: File[], onProgress?: (pct: number) => void): Promise<MediaFile[]> {
  const total = files.reduce((s, f) => s + f.size, 0) || 1
  let done = 0
  const out: MediaFile[] = []
  for (let i = 0; i < files.length; i++) {
    const raw = files[i]
    const isVideo = raw.type.startsWith('video/')
    const f = isVideo ? raw : await asJpeg(raw)
    const ext = isVideo ? (f.type === 'video/quicktime' ? 'mov' : 'mp4') : 'jpg'
    const pathname = `schedule/media/${id}/${String(i + 1).padStart(2, '0')}.${ext}`
    const before = done
    await uploadPresigned(pathname, f, {
      access: 'private',
      handleUploadUrl: '/api/schedule/upload',
      clientPayload: getKey(),
      contentType: f.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
      multipart: f.size > 20 * 1024 * 1024,
      onUploadProgress: (e) => onProgress?.(Math.round(((before + e.loaded) / total) * 100)),
    }).catch((e) => uploadProblem(e, pathname))
    done += f.size
    onProgress?.(Math.round((done / total) * 100))
    out.push({ path: pathname, type: isVideo ? 'video' : 'image', bytes: f.size })
  }
  return out
}

const fileType = (m: MediaFile) => (m.type === 'image' ? 'image/jpeg' : m.path.endsWith('.mov') ? 'video/quicktime' : 'video/mp4')

/** Empty stand-ins for files that are in storage already: enough to schedule them again while the real ones open. */
export const standIns = (media: MediaFile[]) => media.map((m) => new File([], m.path.split('/').pop() || 'file', { type: fileType(m) }))

/** Files of a post that's already on the calendar, to use them again in a new one. */
export async function loadFiles(media: MediaFile[]): Promise<File[]> {
  return Promise.all(
    media.map(async (m) => {
      // The storage link first; some browsers won't let a page read it, so then through the site.
      const direct = await mediaUrl(m.path).then((u) => fetch(u)).catch(() => null)
      const res = direct?.ok ? direct : await fetch(`/api/schedule/media?raw=1&path=${encodeURIComponent(m.path)}`, { headers: { 'x-schedule-key': getKey() }, cache: 'no-store' })
      if (!res.ok) throw new Error('missing')
      const name = m.path.split('/').pop() || 'file'
      const type = fileType(m)
      return new File([await res.blob()], name, { type })
    })
  )
}

/** The same, for a post whose files are only on Instagram. */
export async function loadPosted(id: string, account?: string): Promise<File[]> {
  const get = async (n: number) => {
    const res = await fetch(`/api/schedule/history/file?${new URLSearchParams({ id, n: String(n), ...(account ? { account } : {}) })}`, { headers: { 'x-schedule-key': getKey() }, cache: 'no-store' })
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Instagram didn’t send the file.')
    const type = res.headers.get('content-type') || 'image/jpeg'
    return { file: new File([await res.blob()], `${n + 1}.${type.startsWith('video/') ? 'mp4' : 'jpg'}`, { type }), count: Number(res.headers.get('x-count')) || 1 }
  }
  const first = await get(0)
  const rest = await Promise.all(Array.from({ length: Math.min(first.count, 10) - 1 }, (_, i) => get(i + 1)))
  return [first.file, ...rest.map((r) => r.file)]
}

/** Save files to the phone: the share sheet ("Save image / Save video") where it exists, else open them. */
export async function saveToDevice(paths: { path: string; type: string }[], baseName: string) {
  const urls = await Promise.all(paths.map((p) => mediaUrl(p.path)))
  try {
    const files = await Promise.all(
      urls.map(async (u, i) => {
        const b = await (await fetch(u)).blob()
        const ext = paths[i].type === 'video' ? 'mp4' : 'jpg'
        return new File([b], `${baseName}_${i + 1}.${ext}`, { type: b.type || (ext === 'mp4' ? 'video/mp4' : 'image/jpeg') })
      })
    )
    if (navigator.canShare?.({ files })) {
      await navigator.share({ files })
      return
    }
    for (const f of files) {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(f)
      a.download = f.name
      a.click()
      await new Promise((r) => setTimeout(r, 300))
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return
    for (const u of urls) window.open(u, '_blank')
  }
}

/** Length of a video in seconds (Facebook reels stop at 90). */
export async function videoSeconds(file: File): Promise<number> {
  const v = document.createElement('video')
  v.preload = 'metadata'
  v.src = URL.createObjectURL(file)
  try {
    return await new Promise<number>((ok) => {
      v.onloadedmetadata = () => ok(v.duration || 0)
      v.onerror = () => ok(0)
    })
  } finally {
    URL.revokeObjectURL(v.src)
  }
}

export function targetLabel(p: Platform, t: Target, when: number, item?: ScheduleItem): { text: string; tone: 'wait' | 'busy' | 'ok' | 'bad' } {
  const past = when <= Date.now()
  if (t.state === 'failed') return { text: 'Failed', tone: 'bad' }
  if (t.state === 'done') return { text: p === 'phone' ? 'Posted from phone' : 'Posted', tone: 'ok' }
  if (t.state === 'sent') {
    if (p === 'youtube') return past ? { text: 'Published', tone: 'ok' } : { text: 'Uploaded · YouTube publishes it on time', tone: 'ok' }
    return { text: 'Draft sent to TikTok inbox · finish it in the app', tone: 'ok' }
  }
  if (t.state === 'working') return { text: 'Posting now…', tone: 'busy' }
  if (item?.draft) return { text: 'Draft', tone: 'wait' }
  if (p === 'facebook' && past && item?.targets.instagram?.state === 'failed') return { text: 'Waiting for Instagram', tone: 'busy' }
  if (p === 'phone') return past ? { text: 'Ready to post from phone', tone: 'busy' } : { text: 'Will be ready on your phone', tone: 'wait' }
  return { text: past ? 'Going out soon' : 'Scheduled', tone: 'wait' }
}
