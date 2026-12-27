import 'server-only'
import { findPages, graph, MetaError, type MetaPage } from './instagram'
import { loadFile, saveFile } from './store'
import type { Audience, DayStat, PostKind, PostStat, Results } from './resultTypes'

// Collects the numbers for all BOSS Instagram accounts and keeps them, because Instagram doesn't:
// story numbers vanish after 24 hours and account numbers after 90 days.
// One small file, saved four times a day (free storage allows 2,000 saves a month for the whole site).

const FILE = 'results'
const HOUR = 3600_000
const DAY = 24 * HOUR
const EVERY = 6 * HOUR

/** The timer comes by every 15 to 30 minutes; only these visits look at the results file. */
export const collectHour = (now = new Date()) => now.getUTCHours() % 6 === 1 && now.getUTCMinutes() < 45

export const loadResults = async (): Promise<Results> => (await loadFile<Results>(FILE)) ?? { at: 0, accounts: [], days: {}, posts: [] }

type Metric = { name: string; values?: { value?: unknown }[]; total_value?: { value?: unknown; breakdowns?: { results?: { dimension_values?: string[]; value?: number }[] }[] } }
const read = (data: Metric[] | undefined) => {
  const out: Record<string, number> = {}
  for (const m of data || []) {
    const v = m.total_value?.value ?? m.values?.[0]?.value
    if (typeof v === 'number') out[m.name] = v
  }
  return out
}
/** Too many questions for now: stop and carry on at the next round. */
const tooMany = (e: unknown) => e instanceof MetaError && [4, 17, 32, 613, 80002].includes(e.code || 0)

async function insights(id: string, metrics: string[], page: MetaPage, extra: Record<string, string> = {}): Promise<Record<string, number>> {
  return read((await graph<{ data?: Metric[] }>(`${id}/insights`, { metric: metrics.join(','), ...extra }, 'GET', page.token)).data)
}

const BASE: Record<PostKind, string[]> = {
  reel: ['views', 'reach', 'likes', 'comments', 'shares', 'saved'],
  post: ['views', 'reach', 'likes', 'comments', 'shares', 'saved'],
  carousel: ['views', 'reach', 'likes', 'comments', 'shares', 'saved'],
  story: ['views', 'reach', 'replies', 'shares'],
}
const MORE: Record<PostKind, string[]> = { reel: ['ig_reels_avg_watch_time', 'reels_skip_rate'], post: ['follows'], carousel: ['follows'], story: ['follows'] }

async function measure(p: PostStat, page: MetaPage, now: number) {
  let m: Record<string, number>
  try {
    m = await insights(p.id, [...BASE[p.kind], ...MORE[p.kind]], page)
  } catch (e) {
    if (tooMany(e)) throw e
    if (e instanceof MetaError && e.code === 10) return // a story with under 5 viewers
    m = await insights(p.id, BASE[p.kind], page) // one unsupported number spoils the whole question
    for (const extra of MORE[p.kind]) Object.assign(m, await insights(p.id, [extra], page).catch(() => ({})))
  }
  const set = (k: keyof PostStat, v: number | undefined) => {
    if (v !== undefined) (p as unknown as Record<string, number>)[k] = v
  }
  for (const k of ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'replies', 'follows'] as const) set(k, m[k])
  // Meta gives the average watch time in milliseconds.
  if (m.ig_reels_avg_watch_time !== undefined) set('watch', Math.round(m.ig_reels_avg_watch_time / 100) / 10)
  if (m.reels_skip_rate !== undefined) set('skip', Math.round(m.reels_skip_rate <= 1 && m.reels_skip_rate > 0 ? m.reels_skip_rate * 100 : m.reels_skip_rate))
  // Only answers for posts that were shared to Facebook.
  if (p.kind !== 'story') set('fb', (await insights(p.id, ['facebook_views'], page).catch(() => ({}) as Record<string, number>)).facebook_views)
  p.seen = now
}

interface Media {
  id: string
  caption?: string
  media_type?: string
  media_product_type?: string
  timestamp: string
  permalink?: string
  thumbnail_url?: string
  media_url?: string
}
const kindOf = (m: Media): PostKind => (m.media_product_type === 'STORY' ? 'story' : m.media_product_type === 'REELS' || m.media_type === 'VIDEO' ? 'reel' : m.media_type === 'CAROUSEL_ALBUM' ? 'carousel' : 'post')
const FIELDS = 'id,caption,media_type,media_product_type,timestamp,permalink,thumbnail_url,media_url'

/** Midnight in Toronto for a YYYY-MM-DD, as Unix seconds. */
function midnight(day: string): number {
  const noon = new Date(`${day}T12:00:00Z`)
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', hour: 'numeric', hourCycle: 'h23' }).format(noon))
  return Math.floor(+noon / 1000) - hour * 3600
}
export const torontoDay = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms)

async function audience(ig: string, page: MetaPage, now: number): Promise<Audience | undefined> {
  for (const who of ['followers', 'engaged'] as const) {
    const metric = who === 'followers' ? 'follower_demographics' : 'engaged_audience_demographics'
    const get = async (breakdown: string): Promise<[string, number][]> => {
      const r = await graph<{ data?: Metric[] }>(`${ig}/insights`, { metric, period: 'lifetime', timeframe: 'this_month', metric_type: 'total_value', breakdown }, 'GET', page.token)
      return (r.data?.[0]?.total_value?.breakdowns?.[0]?.results || []).map((x): [string, number] => [x.dimension_values?.at(-1) || '', x.value || 0]).filter((x) => x[0]).sort((a, b) => b[1] - a[1]).slice(0, 12)
    }
    try {
      const [city, country, age, gender] = [await get('city'), await get('country'), await get('age'), await get('gender')]
      if (city.length || country.length) return { at: now, who, city, country, age, gender }
    } catch (e) {
      if (tooMany(e)) throw e
    }
  }
}

async function collectAccount(r: Results, page: MetaPage, main: boolean, now: number, until: number) {
  const ig = page.ig!
  const old = r.accounts.find((a) => a.id === ig)
  const acct = old ?? { id: ig, username: page.username || page.name, main, followers: 0 }
  if (!old) r.accounts.push(acct)
  acct.main = main
  acct.username = page.username || acct.username
  delete acct.problem
  const days = (r.days[ig] ??= {})
  const time = () => Date.now() < until
  try {
    const me = await graph<{ followers_count?: number }>(ig, { fields: 'followers_count' }, 'GET', page.token)
    if (typeof me.followers_count === 'number') {
      acct.followers = me.followers_count
      ;(days[torontoDay(now)] ??= {}).followers = me.followers_count
    }

    // Stories first: they are the numbers that disappear.
    const stories = await graph<{ data?: Media[] }>(`${ig}/stories`, { fields: FIELDS, limit: '50' }, 'GET', page.token).catch((e) => {
      if (tooMany(e)) throw e
      return { data: [] as Media[] }
    })
    const first = !r.posts.some((p) => p.acct === ig && p.kind !== 'story')
    const feed = await graph<{ data?: Media[] }>(`${ig}/media`, { fields: FIELDS, limit: first ? '100' : '50' }, 'GET', page.token)
    const todo: PostStat[] = []
    for (const m of [...(stories.data || []).map((x) => ({ ...x, media_product_type: 'STORY' })), ...(feed.data || [])]) {
      const kind = kindOf(m)
      let p = r.posts.find((x) => x.id === m.id)
      if (!p) {
        p = { id: m.id, acct: ig, kind, text: '', at: +new Date(m.timestamp), lang: 'en', seen: 0 }
        r.posts.push(p)
      }
      p.text = (m.caption || '').slice(0, 180)
      p.lang = /[\u0B80-\u0BFF]{3}/.test(m.caption || '') ? 'ta' : 'en'
      p.link = m.permalink
      p.thumb = m.thumbnail_url || (m.media_type === 'IMAGE' || m.media_type === 'CAROUSEL_ALBUM' ? m.media_url : undefined)
      const age = now - p.at
      if (kind === 'story' || !p.seen || age < 30 * DAY || (now - p.seen > 14 * DAY && age < 180 * DAY)) todo.push(p)
    }
    todo.sort((a, b) => Number(b.kind === 'story') - Number(a.kind === 'story') || b.at - a.at)
    for (let i = 0; i < Math.min(todo.length, 110) && time(); i += 4) await Promise.all(todo.slice(i, i + 4).map((p) => measure(p, page, now).catch((e) => { if (tooMany(e)) throw e })))

    // Day by day. The last three days are asked again because Instagram's numbers arrive up to 48 hours late.
    const want: string[] = []
    // Instagram keeps 90 days, so the first rounds also fetch the past, the newest days first.
    for (let n = 1; n <= 88 && want.length < 45; n++) {
      const d = torontoDay(now - n * DAY)
      if (acct.oldest && d <= acct.oldest) break
      if (n <= 3 || days[d]?.views === undefined) want.push(d)
    }
    for (let i = 0; i < want.length && time(); i += 5)
      await Promise.all(
        want.slice(i, i + 5).map(async (d) => {
          const from = midnight(d)
          const to = midnight(torontoDay((from + 30 * 3600) * 1000)) - 1
          const m = await insights(ig, ['views', 'reach', 'total_interactions'], page, { period: 'day', metric_type: 'total_value', since: String(from), until: String(to) }).catch((e) => {
            if (tooMany(e) || now - from * 1000 < 28 * DAY) throw e
            if (!acct.oldest || d > acct.oldest) acct.oldest = d // before the account was a business account, or too long ago
            return null
          })
          if (!m) return
          const row: DayStat = (days[d] ??= {})
          row.views = m.views ?? 0
          row.reach = m.reach ?? 0
          row.actions = m.total_interactions ?? 0
        })
      )

    if (time() && now - (acct.audience?.at || 0) > 6 * DAY) acct.audience = (await audience(ig, page, now)) ?? acct.audience
  } catch (e) {
    acct.problem = tooMany(e) ? 'Instagram asked for a pause. The rest comes next time.' : e instanceof Error ? e.message : 'Instagram didn’t answer'
  }
}

/** Collects if the last round is old enough. Returns the current results either way. */
export async function collectResults(budget = 200_000, force = false): Promise<Results> {
  const now = Date.now()
  const r = await loadResults()
  if (now - r.at < (force ? 10 * 60_000 : EVERY - 45 * 60_000)) return r
  const pages = (await findPages()).filter((p) => p.ig)
  for (let i = 0; i < pages.length; i += 3) await Promise.all(pages.slice(i, i + 3).map((p, n) => collectAccount(r, p, i + n === 0, now, now + budget * 0.85)))
  r.accounts = pages.flatMap((p) => r.accounts.filter((a) => a.id === p.ig))
  r.at = now
  // Two years of posts and days is plenty, and keeps the file small.
  r.posts = r.posts.filter((p) => now - p.at < 730 * DAY && (p.seen || now - p.at < 2 * DAY)).sort((a, b) => b.at - a.at)
  const oldest = torontoDay(now - 730 * DAY)
  for (const d of Object.values(r.days)) for (const k of Object.keys(d)) if (k < oldest) delete d[k]
  await saveFile(FILE, r)
  return r
}
