import 'server-only'
import type { AccountStatus, ScheduleItem, Target } from './types'
import { mediaLink } from './store'

// Instagram Graph API (Instagram API with Facebook Login).
//   META_ACCESS_TOKEN  a Page access token for the BOSS Facebook Page (long-lived ones don't expire)
//   IG_USER_ID         the Instagram professional account id linked to that Page
// Publishing is two steps: create a "container" (Instagram downloads the file), wait until it's
// FINISHED, then publish it. Carousels make one container per slide plus one for the carousel.

const VERSION = process.env.META_GRAPH_VERSION || 'v24.0'
export const GRAPH_BASE = `${process.env.META_GRAPH_BASE || 'https://graph.facebook.com'}/${VERSION}`

const env = () => ({ token: process.env.META_ACCESS_TOKEN || '', ig: process.env.IG_USER_ID || '' })

export async function graph<T = Record<string, unknown>>(path: string, params: Record<string, string | boolean | undefined> = {}, method: 'GET' | 'POST' = 'GET', token = env().token): Promise<T> {
  const body = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined) body.set(k, String(v))
  body.set('access_token', token)
  const res = await fetch(method === 'GET' ? `${GRAPH_BASE}/${path}?${body}` : `${GRAPH_BASE}/${path}`, {
    method,
    ...(method === 'POST' ? { body } : {}),
    cache: 'no-store',
  })
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; error_user_msg?: string } } & T
  if (!res.ok || json.error) throw new Error(json.error?.error_user_msg || json.error?.message || `Meta said ${res.status}`)
  return json
}

export async function instagramStatus(): Promise<AccountStatus> {
  const { token, ig } = env()
  const missing = [!token && 'META_ACCESS_TOKEN', !ig && 'IG_USER_ID'].filter(Boolean) as string[]
  if (missing.length) return { ready: false, missing }
  try {
    const me = await graph<{ username?: string }>(ig, { fields: 'username' })
    return { ready: true, name: me.username ? `@${me.username}` : 'Connected' }
  } catch (e) {
    return { ready: false, problem: e instanceof Error ? e.message : 'Could not reach Instagram' }
  }
}

type Container = { status_code?: string; status?: string }

async function containerState(id: string) {
  const c = await graph<Container>(id, { fields: 'status_code,status' })
  return { code: c.status_code || 'IN_PROGRESS', detail: c.status || '' }
}

/**
 * Moves one Instagram target forward by one step. Called by the timer until it reports done or failed.
 * Steps: create containers → wait for FINISHED → (carousel container → wait) → publish.
 */
export async function stepInstagram(item: ScheduleItem, t: Target): Promise<void> {
  const { ig } = env()
  const as = t.as || (item.media[0]?.type === 'video' ? 'reel' : 'post')
  const media = item.media.slice(0, 10)
  if (!media.length) throw new Error('Nothing to post.')
  const caption = item.caption.slice(0, 2200)

  // 1. Create the containers.
  if (!t.containers?.length) {
    const ids: string[] = []
    if (as === 'story') {
      const m = media[0]
      const url = await mediaLink(m.path)
      ids.push((await graph<{ id: string }>(`${ig}/media`, m.type === 'video' ? { media_type: 'STORIES', video_url: url } : { media_type: 'STORIES', image_url: url }, 'POST')).id)
    } else if (media.length === 1) {
      const m = media[0]
      const url = await mediaLink(m.path)
      ids.push(
        (await graph<{ id: string }>(`${ig}/media`, m.type === 'video' ? { media_type: 'REELS', video_url: url, caption, share_to_feed: true } : { image_url: url, caption }, 'POST')).id
      )
    } else {
      for (const m of media) {
        const url = await mediaLink(m.path)
        ids.push((await graph<{ id: string }>(`${ig}/media`, m.type === 'video' ? { media_type: 'VIDEO', video_url: url, is_carousel_item: true } : { image_url: url, is_carousel_item: true }, 'POST')).id)
      }
    }
    t.containers = ids
    t.at = Date.now()
    return
  }

  // Containers expire after 24 hours; give up well before.
  if (t.at && Date.now() - t.at > 6 * 3600_000) throw new Error('Instagram took too long to process the files. Press Try again.')

  // 2. Wait for every container to finish processing.
  for (const id of t.containers) {
    const s = await containerState(id)
    if (s.code === 'ERROR' || s.code === 'EXPIRED') throw new Error(`Instagram couldn’t use a file (${s.detail || s.code}). Check it’s a JPG photo or an MP4 video in the right size.`)
    if (s.code !== 'FINISHED') return
  }

  // 3. Carousels need one more container that holds the slides.
  let creation = t.containers[0]
  if (t.containers.length > 1) {
    if (!t.carousel) {
      t.carousel = (await graph<{ id: string }>(`${ig}/media`, { media_type: 'CAROUSEL', children: t.containers.join(','), caption }, 'POST')).id
      return
    }
    const s = await containerState(t.carousel)
    if (s.code === 'ERROR' || s.code === 'EXPIRED') throw new Error(`Instagram couldn’t build the carousel (${s.detail || s.code}).`)
    if (s.code !== 'FINISHED') return
    creation = t.carousel
  }

  // 4. Publish.
  const pub = await graph<{ id: string }>(`${ig}/media_publish`, { creation_id: creation }, 'POST')
  t.remoteId = pub.id
  t.state = 'done'
  t.at = Date.now()
  try {
    t.link = (await graph<{ permalink?: string }>(pub.id, { fields: 'permalink' })).permalink
  } catch {
    // the post is up; the link is just a nice extra
  }
}
