import 'server-only'
import type { AccountStatus, ScheduleItem, Target } from './types'
import { mediaLink } from './store'

// Instagram Graph API (Instagram API with Facebook Login).
//   META_ACCESS_TOKEN  a system-user token (or Page token) for the BOSS Facebook Page
//   IG_USER_ID         optional: only needed if the token can see more than one Instagram account
// Publishing is two steps: create a "container" (Instagram downloads the file), wait until it's
// FINISHED, then publish it. Carousels make one container per slide plus one for the carousel.

const VERSION = process.env.META_GRAPH_VERSION || 'v24.0'
export const GRAPH_BASE = `${process.env.META_GRAPH_BASE || 'https://graph.facebook.com'}/${VERSION}`

/** The key as pasted in Vercel, without stray spaces, line breaks, quotes or a "META_ACCESS_TOKEN=" in front. */
export const metaToken = () => (process.env.META_ACCESS_TOKEN || '').replace(/[\s"'`\u200b\ufeff]/g, '').replace(/^(META_ACCESS_TOKEN=|Bearer)/i, '')
const env = () => ({ token: metaToken() })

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

/** Catches a wrong or cut-off paste before asking Meta. Never includes the key itself. */
export function tokenProblem(): string | null {
  const t = metaToken()
  if (/^\d+\|/.test(t)) return 'That is an app token. Use the one from System users → Generate token (it starts with EAA).'
  if (!/^EAA/.test(t)) return 'META_ACCESS_TOKEN is not a Meta key: it should start with EAA. Copy it again from System users → Generate token.'
  if (!/^[A-Za-z0-9]+$/.test(t)) return 'META_ACCESS_TOKEN has characters that don’t belong (like … or •). Use Meta’s Copy button, then paste again.'
  if (t.length < 100) return `META_ACCESS_TOKEN looks cut off (${t.length} characters). Use Meta’s Copy button, then paste again.`
  return null
}

export interface MetaPage {
  id: string
  name: string
  token: string
  ig?: string
}
let known: { key: string; page: MetaPage } | null = null

/** The Facebook Page behind the token, and the Instagram account linked to it. */
export async function findPage(): Promise<MetaPage> {
  const { token } = env()
  const want = process.env.IG_USER_ID || ''
  const key = `${token}|${want}`
  if (known?.key === key) return known.page
  type Row = { id: string; name: string; category?: string; access_token?: string; instagram_business_account?: { id: string } }
  let page: MetaPage | undefined
  try {
    // "category" only exists on Pages, so this fails for a system-user or personal token.
    const me = await graph<Row>('me', { fields: 'id,name,category,instagram_business_account' })
    if (me.category) page = { id: me.id, name: me.name, token, ig: want || me.instagram_business_account?.id }
  } catch {
    // not a Page token: look through the Pages it manages
  }
  if (!page) {
    const { data = [] } = await graph<{ data?: Row[] }>('me/accounts', { fields: 'id,name,access_token,instagram_business_account', limit: '100' })
    if (!data.length) throw new Error('This key can’t see any Facebook Page. In Meta, assign the Page to the system user, then make a new key.')
    const linked = data.filter((p) => p.instagram_business_account && (!want || p.instagram_business_account.id === want))
    if (!linked.length) throw new Error(`No Instagram account found on ${data.map((p) => p.name).join(', ')}. Check it’s linked to the Page and assigned to the system user.`)
    if (linked.length > 1) throw new Error(`This key sees several Instagram accounts. Add IG_USER_ID in Vercel: ${linked.map((p) => `${p.name} = ${p.instagram_business_account!.id}`).join(', ')}`)
    const hit = linked[0]
    page = { id: hit.id, name: hit.name, token: hit.access_token || token, ig: hit.instagram_business_account!.id }
  }
  known = { key, page }
  return page
}

async function igId(): Promise<string> {
  const id = process.env.IG_USER_ID || (await findPage()).ig
  if (!id) throw new Error('No Instagram account is linked to this Facebook Page.')
  return id
}

export async function instagramStatus(): Promise<AccountStatus> {
  if (!env().token) return { ready: false, missing: ['META_ACCESS_TOKEN'] }
  const wrong = tokenProblem()
  if (wrong) return { ready: false, problem: wrong }
  try {
    const ig = await igId()
    const me = await graph<{ username?: string }>(ig, { fields: 'username' })
    return { ready: true, name: me.username ? `@${me.username}` : 'Connected' }
  } catch (e) {
    return { ready: false, problem: e instanceof Error ? e.message : 'Could not reach Instagram' }
  }
}

export const addNote = (t: Target, text: string) => {
  if (!t.note?.includes(text)) t.note = t.note ? `${t.note} ${text}` : text
}

/** The Page's own place id, if its address is filled in. Without one the post goes out with no location. */
async function officeLocation(t: Target): Promise<string | undefined> {
  const page = await findPage()
  const p = await graph<{ location?: { latitude?: number } }>(page.id, { fields: 'location' }, 'GET', page.token).catch(() => null)
  if (p?.location?.latitude) return page.id
  addNote(t, 'No location: add the office address to the Facebook Page.')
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
  const ig = await igId()
  const as = t.as || (item.media[0]?.type === 'video' ? 'reel' : 'post')
  const media = item.media.slice(0, 10)
  if (!media.length) throw new Error('Nothing to post.')
  const caption = item.caption.slice(0, 2200)
  const o = item.options || {}
  const ai = o.aiLabel ? { is_ai_generated: true } : {}
  // Photos need a spot for each tag: a row along the bottom. Videos take names only.
  const tagged = (video: boolean) => (o.tags?.length ? { user_tags: JSON.stringify(o.tags.map((username, i) => (video ? { username } : { username, x: +((i + 1) / (o.tags!.length + 1)).toFixed(2), y: 0.85 }))) } : {})
  const shared = async () => ({
    ...(o.collaborators?.length ? { collaborators: JSON.stringify(o.collaborators) } : {}),
    ...(o.location ? { location_id: await officeLocation(t) } : {}),
    ...ai,
  })

  // 1. Create the containers.
  if (!t.containers?.length) {
    const ids: string[] = []
    if (as === 'story') {
      const m = media[0]
      const url = await mediaLink(m.path)
      ids.push((await graph<{ id: string }>(`${ig}/media`, { media_type: 'STORIES', ...(m.type === 'video' ? { video_url: url } : { image_url: url }), ...tagged(m.type === 'video'), ...ai }, 'POST')).id)
    } else if (media.length === 1) {
      const m = media[0]
      const url = await mediaLink(m.path)
      ids.push(
        (await graph<{ id: string }>(`${ig}/media`, 
          m.type === 'video'
            ? { media_type: 'REELS', video_url: url, caption, share_to_feed: true, ...(o.cover ? { thumb_offset: String(o.cover) } : {}), ...(o.trial ? { trial_params: JSON.stringify({ graduation_strategy: 'SS_PERFORMANCE' }) } : {}), ...tagged(true), ...(await shared()) }
            : { image_url: url, caption, alt_text: m.alt, ...tagged(false), ...(await shared()) },
          'POST'
        )).id
      )
    } else {
      for (const [n, m] of media.entries()) {
        const url = await mediaLink(m.path)
        ids.push((await graph<{ id: string }>(`${ig}/media`, m.type === 'video' ? { media_type: 'VIDEO', video_url: url, is_carousel_item: true } : { image_url: url, is_carousel_item: true, alt_text: m.alt, ...(n === 0 ? tagged(false) : {}) }, 'POST')).id)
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
      t.carousel = (await graph<{ id: string }>(`${ig}/media`, { media_type: 'CAROUSEL', children: t.containers.join(','), caption, ...(await shared()) }, 'POST')).id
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
  if (as === 'story') return
  if (o.firstComment)
    await graph(`${pub.id}/comments`, { message: o.firstComment }, 'POST').catch((e) => addNote(t, `First comment didn’t work: ${e.message}`))
  if (o.commentsOff) await graph(pub.id, { comment_enabled: false }, 'POST').catch((e) => addNote(t, `Comments are still on: ${e.message}`))
}
