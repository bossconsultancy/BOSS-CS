import 'server-only'
import type { AccountStatus, InstagramAccount, ScheduleItem, Target } from './types'
import { mediaLink } from './store'
import { countTags, limitTags, TAG_LIMIT } from '@/lib/social/hashtags'
import { BOSS_ACCOUNTS, MAIN_ACCOUNT } from './accounts'

// Instagram Graph API (Instagram API with Facebook Login).
//   META_ACCESS_TOKEN  a system-user token (or Page token) for the BOSS Facebook Page
//   IG_USER_ID         optional: which account is the main one (otherwise @bossconsultancy)
// Publishing is two steps: create a "container" (Instagram downloads the file), wait until it's
// FINISHED, then publish it. Carousels make one container per slide plus one for the carousel.

const VERSION = process.env.META_GRAPH_VERSION || 'v24.0'
export const GRAPH_BASE = `${process.env.META_GRAPH_BASE || 'https://graph.facebook.com'}/${VERSION}`

/** The key as pasted in Vercel, without stray spaces, line breaks, quotes or a "META_ACCESS_TOKEN=" in front. */
export const metaToken = () => (process.env.META_ACCESS_TOKEN || '').replace(/[\s"'`\u200b\ufeff]/g, '').replace(/^(META_ACCESS_TOKEN=|Bearer)/i, '')
const env = () => ({ token: metaToken() })

export class MetaError extends Error {
  code?: number
  constructor(message: string, code?: number) {
    super(message)
    this.code = code
  }
}

export async function graph<T = Record<string, unknown>>(path: string, params: Record<string, string | boolean | undefined> = {}, method: 'GET' | 'POST' = 'GET', token = env().token): Promise<T> {
  const body = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined) body.set(k, String(v))
  body.set('access_token', token)
  const res = await fetch(method === 'GET' ? `${GRAPH_BASE}/${path}?${body}` : `${GRAPH_BASE}/${path}`, {
    method,
    ...(method === 'POST' ? { body } : {}),
    cache: 'no-store',
  })
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; error_user_msg?: string; code?: number } } & T
  if (!res.ok || json.error) throw new MetaError(json.error?.error_user_msg || json.error?.message || `Meta said ${res.status}`, json.error?.code)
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
  /** The Instagram account linked to this Page. */
  ig?: string
  username?: string
}
let known: { key: string; at: number; pages: MetaPage[] } | null = null

/**
 * Every Facebook Page the key can post to that has an Instagram account, the main BOSS one first.
 * Remembered for a minute only, so an account that was just assigned in Meta shows up by itself.
 */
export async function findPages(): Promise<MetaPage[]> {
  const { token } = env()
  if (known?.key === token && Date.now() - known.at < 60_000) return known.pages
  type Row = { id: string; name: string; category?: string; access_token?: string; instagram_business_account?: { id: string; username?: string } }
  const fields = 'id,name,instagram_business_account{id,username}'
  const page = (r: Row): MetaPage => ({ id: r.id, name: r.name, token: r.access_token || token, ig: r.instagram_business_account?.id, username: r.instagram_business_account?.username })
  let pages: MetaPage[] = []
  try {
    // "category" only exists on Pages, so this fails for a system-user or personal token.
    const me = await graph<Row>('me', { fields: `${fields},category` })
    if (me.category) pages = [page(me)]
  } catch {
    // not a Page token: look through the Pages it manages
  }
  if (!pages.length) {
    const { data = [] } = await graph<{ data?: Row[] }>('me/accounts', { fields: `${fields},access_token`, limit: '100' })
    if (!data.length) throw new Error('This key can’t see any Facebook Page. In Meta, assign the Page to the system user, then make a new key.')
    pages = data.filter((p) => p.instagram_business_account).map(page)
    if (!pages.length) throw new Error(`No Instagram account found on ${data.map((p) => p.name).join(', ')}. Check it’s linked to the Page and assigned to the system user.`)
  }
  const first = (p: MetaPage) => (process.env.IG_USER_ID ? p.ig === process.env.IG_USER_ID.trim() : p.username === MAIN_ACCOUNT)
  const rank = (p: MetaPage) => (first(p) ? -1 : (BOSS_ACCOUNTS.indexOf(p.username || '') + 99) % 99)
  pages.sort((a, b) => rank(a) - rank(b))
  known = { key: token, at: Date.now(), pages }
  return pages
}

/** The Page to post to: the one behind this Instagram account, or the main one. */
export async function findPage(account?: string): Promise<MetaPage> {
  const pages = await findPages()
  if (!account) return pages[0]
  const hit = pages.find((p) => p.ig === account)
  if (!hit) throw new Error('The site can’t post to this account any more. In Meta, check it’s still assigned to the BOSS Scheduler system user.')
  return hit
}

async function igId(account?: string): Promise<string> {
  const id = (await findPage(account)).ig
  if (!id) throw new Error('No Instagram account is linked to this Facebook Page.')
  return id
}

export async function instagramAccounts(): Promise<InstagramAccount[]> {
  return (await findPages()).filter((p) => p.ig).map((p, i) => ({ id: p.ig!, username: p.username || p.name, main: i === 0 }))
}

export async function instagramStatus(): Promise<AccountStatus> {
  if (!env().token) return { ready: false, missing: ['META_ACCESS_TOKEN'] }
  const wrong = tokenProblem()
  if (wrong) return { ready: false, problem: wrong }
  try {
    const accounts = await instagramAccounts()
    if (!accounts.length) throw new Error('No Instagram account is linked to this Facebook Page.')
    return { ready: true, name: accounts.map((a) => `@${a.username}`).join(', '), accounts }
  } catch (e) {
    return { ready: false, problem: e instanceof Error ? e.message : 'Could not reach Instagram' }
  }
}

export const addNote = (t: Target, text: string) => {
  if (!t.note?.includes(text)) t.note = t.note ? `${t.note} ${text}` : text
}

/** The Page's own place id, if its address is filled in. Without one the post goes out with no location. */
async function officeLocation(t: Target, account?: string): Promise<string | undefined> {
  const page = await findPage(account)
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
  const ig = await igId(item.account)
  const as = t.as || (item.media[0]?.type === 'video' ? 'reel' : 'post')
  const media = item.media.slice(0, 10)
  if (!media.length) throw new Error('Nothing to post.')
  const caption = limitTags(item.caption).slice(0, 2200)
  const o = item.options || {}
  const ai = o.aiLabel ? { is_ai_generated: true } : {}
  // Photos need a spot for each tag: a row along the bottom. Videos take names only.
  const tagged = (video: boolean) => (o.tags?.length ? { user_tags: JSON.stringify(o.tags.map((username, i) => (video ? { username } : { username, x: +((i + 1) / (o.tags!.length + 1)).toFixed(2), y: 0.85 }))) } : {})
  const shared = async () => ({
    ...(o.collaborators?.length ? { collaborators: JSON.stringify(o.collaborators) } : {}),
    ...(o.location ? { location_id: await officeLocation(t, item.account) } : {}),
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
  // The five hashtags are counted over the caption and the comments together.
  const comment = o.firstComment && limitTags(o.firstComment, Math.max(0, TAG_LIMIT - countTags(limitTags(item.caption)))).trim()
  if (comment)
    await graph(`${pub.id}/comments`, { message: comment }, 'POST').catch((e) => addNote(t, `First comment didn’t work: ${e.message}`))
  if (o.commentsOff) await graph(pub.id, { comment_enabled: false }, 'POST').catch((e) => addNote(t, `Comments are still on: ${e.message}`))
}
