import 'server-only'
import type { AccountStatus, ScheduleItem, Target } from './types'
import { mediaBytes } from './store'
import { limitTags } from '@/lib/social/hashtags'

// TikTok and YouTube Shorts go out through Zernio (zernio.com, API v2). Posting to them directly needs
// an audit by TikTok and Google first; until then every post stays private.
//   ZERNIO_API_KEY      from zernio.com → API keys. The TikTok and YouTube accounts are connected there.
//   ZERNIO_TIKTOK_ID, ZERNIO_YOUTUBE_ID   optional: only if several accounts of one kind are connected

const BASE = process.env.ZERNIO_API_BASE || 'https://api.zernio.com/v2'
const NAME = { tiktok: 'TikTok', youtube: 'YouTube' } as const
export type ViaZernio = keyof typeof NAME

const key = () => (process.env.ZERNIO_API_KEY || '').replace(/[\s"'`\u200b\ufeff]/g, '').replace(/^(ZERNIO_API_KEY=|Bearer)/i, '')
export const zernioOn = () => Boolean(key())

async function api<T>(path: string, init: { method?: 'GET' | 'POST'; body?: unknown; once?: string } = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: init.method || 'GET',
    headers: {
      Authorization: `Bearer ${key()}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.once ? { 'Idempotency-Key': init.once } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  })
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } | string }
  if (!res.ok) {
    const said = typeof json.error === 'string' ? json.error : json.error?.message
    if (res.status === 401) throw new Error('Zernio didn’t accept ZERNIO_API_KEY. Make a new key there and paste it in Vercel.')
    throw new Error(said || `Zernio answered ${res.status}`)
  }
  return json
}

interface Account {
  id: string
  platform: string
  username: string
  displayName: string | null
  status: 'connected' | 'disconnected' | 'parked'
  isEnabled: boolean
  needsReconnection: boolean
}

// The Scheduler asks for this on every refresh; once a minute is plenty.
let cache: { key: string; at: number; list: Account[] } | null = null
async function accounts(): Promise<Account[]> {
  if (cache && cache.key === key() && Date.now() - cache.at < 60_000) return cache.list
  const { data } = await api<{ data: Account[] }>('/accounts?limit=100')
  cache = { key: key(), at: Date.now(), list: data || [] }
  return cache.list
}

async function account(p: ViaZernio): Promise<Account> {
  const want = (p === 'tiktok' ? process.env.ZERNIO_TIKTOK_ID : process.env.ZERNIO_YOUTUBE_ID)?.trim()
  const list = (await accounts()).filter((a) => a.platform === p && a.isEnabled !== false && (!want || a.id === want))
  if (!list.length) throw new Error(`Connect your ${NAME[p]} account at zernio.com.`)
  const good = list.filter((a) => a.status === 'connected' && !a.needsReconnection)
  if (!good.length) throw new Error(`${NAME[p]} needs to be connected again at zernio.com.`)
  if (good.length > 1) throw new Error(`Several ${NAME[p]} accounts are connected. Add ZERNIO_${p.toUpperCase()}_ID in Vercel: ${good.map((a) => `${a.username} = ${a.id}`).join(', ')}`)
  return good[0]
}

export async function zernioStatus(p: ViaZernio): Promise<AccountStatus> {
  if (!zernioOn()) return { ready: false, missing: ['ZERNIO_API_KEY'], via: 'zernio' }
  try {
    const a = await account(p)
    return { ready: true, name: a.displayName || a.username, via: 'zernio' }
  } catch (e) {
    return { ready: false, problem: e instanceof Error ? e.message : 'Could not reach Zernio', via: 'zernio' }
  }
}

// TikTok and YouTube usually go out one after the other: send the file once and use it for both.
let lastUpload: { path: string; at: number; url: string } | null = null

async function sendVideo(path: string, once: string): Promise<string> {
  if (lastUpload?.path === path && Date.now() - lastUpload.at < 30 * 60_000) return lastUpload.url
  const { buf, type } = await mediaBytes(path)
  const up = await api<{ id: string; uploadUrl: string }>('/media/uploads', {
    method: 'POST',
    once: `${once}-file`,
    body: { filename: path.split('/').pop() || 'video.mp4', contentType: type, size: buf.length },
  })
  const put = await fetch(up.uploadUrl, { method: 'PUT', headers: { 'Content-Type': type }, body: new Uint8Array(buf) })
  if (!put.ok) throw new Error(`The video didn’t upload to Zernio (${put.status}).`)
  const { url } = await api<{ url: string }>(`/media/uploads/${encodeURIComponent(up.id)}/complete`, { method: 'POST' })
  lastUpload = { path, at: Date.now(), url }
  return url
}

interface Post {
  id: string
  platforms: {
    platform: string
    status: 'pending' | 'processing' | 'uploading' | 'published' | 'failed' | 'cancelled'
    platformPostUrl: string | null
    error: { message: string } | null
    deferral?: { estimatedPublishAt: string | null } | null
    hold?: { reason: string }
  }[]
}

/** First call: hand the video over. Later calls: only check on it, so it can never be posted twice. */
export async function stepZernio(p: ViaZernio, item: ScheduleItem, t: Target): Promise<void> {
  if (!t.containers?.length) {
    const video = item.media.find((m) => m.type === 'video')
    if (!video) throw new Error(`${NAME[p]} needs a video.`)
    const { id: accountId } = await account(p)
    const once = `boss-${item.id}-${p}-${item.updated}` // new for each try, the same if a request is repeated
    const url = await sendVideo(video.path, once)
    const o = item.options || {}
    const platformOptions =
      p === 'youtube'
        ? {
            title: (t.title || item.title).replace(/[<>]/g, '').slice(0, 100),
            visibility: t.privacy || 'public',
            madeForKids: false,
            ...(o.aiLabel ? { containsSyntheticMedia: true } : {}),
            ...(o.firstComment ? { firstComment: o.firstComment } : {}),
          }
        : {
            allowComment: true,
            contentPreviewConfirmed: true,
            expressConsentGiven: true,
            ...(o.aiLabel ? { videoMadeWithAi: true } : {}),
            ...(o.cover ? { videoCoverTimestampMs: o.cover } : {}),
          }
    const post = await api<Post>('/posts', {
      method: 'POST',
      once,
      body: {
        content: p === 'youtube' ? item.caption.replace(/[<>]/g, '') : limitTags(item.caption).slice(0, 2200),
        mediaItems: [{ type: 'video', url }],
        platforms: [{ platform: p, accountId, platformOptions }],
        publishNow: true,
        externalId: `${item.id}-${p}`,
      },
    })
    t.containers = [post.id]
    t.at = Date.now()
    return
  }

  const post = await api<Post>(`/posts/${encodeURIComponent(t.containers[0])}`)
  const leg = post.platforms.find((x) => x.platform === p)
  if (!leg) throw new Error(`Zernio lost track of this post. Look on ${NAME[p]} before pressing Try again.`)
  if (leg.status === 'failed' || leg.status === 'cancelled') throw new Error(leg.error?.message || `${NAME[p]} refused the video.`)
  if (leg.status === 'published') {
    t.state = 'done'
    t.at = Date.now()
    t.link = leg.platformPostUrl || undefined
    t.note = undefined
    return
  }
  if (leg.hold) t.note = `On hold: connect ${NAME[p]} again at zernio.com and it goes out by itself.`
  else if (leg.deferral) t.note = `${NAME[p]}’s daily limit is reached. It goes out by itself when there’s room.`
  if (t.at && Date.now() - t.at > 24 * 3600_000 && !leg.deferral) throw new Error(`${NAME[p]} still hasn’t finished after a day. Look there before pressing Try again.`)
}
