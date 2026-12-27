import 'server-only'
import OpenAI from 'openai'
import { careful, parseJson } from './openai'
import type { PostContent } from './post'

// Free stock photos from Pixabay (PIXABAY_API_KEY) or Pexels (PEXELS_API_KEY), or both. A small vision model looks at the
// thumbnails, picks the one that fits the story and says where the faces are, so the design never cuts them.

const PEXELS = process.env.PEXELS_API_BASE || 'https://api.pexels.com'
const PIXABAY = process.env.PIXABAY_API_BASE || 'https://pixabay.com'
const clean = (v?: string) => (v || '').replace(/[\s"'`]/g, '')
const pexelsKey = () => clean(process.env.PEXELS_API_KEY)
const pixabayKey = () => clean(process.env.PIXABAY_API_KEY)
export const stockReady = () => Boolean(pexelsKey() || pixabayKey())

/** One photo, from either site. Pixabay ids start with "b". */
interface Shot {
  id: string
  small: string
  medium: string
  full: string
  alt: string
  by: string
  page: string
  site: 'Pexels' | 'Pixabay'
}
interface Raw {
  id: number
  width: number
  height: number
  url: string
  alt?: string
  photographer?: string
  src: Record<string, string>
}
export interface StockHit {
  id: string
  thumb: string
  alt: string
  by: string
}
export interface StockPhoto {
  id: string
  image: string
  faces: number[][]
  credit: { name: string; url: string; site?: string }
}

async function ask<T>(url: string, site: string, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, { headers, next: { revalidate: 86_400 }, signal: AbortSignal.timeout(12_000) })
  const text = await res.text()
  if (res.status === 429) throw new Error('The free photo limit is used up for now. Try again later.')
  if (res.status === 401 || res.status === 403 || /api key/i.test(res.ok ? '' : text)) throw new Error(`${site} didn’t accept the key. Check it in Vercel.`)
  if (!res.ok) throw new Error(`${site} answered ${res.status}. Try again.`)
  return JSON.parse(text) as T
}

const fromPexels = (p: Raw): Shot => {
  const u = new URL(p.src.original || p.src.large2x)
  if (!process.env.PEXELS_API_BASE && u.hostname !== 'images.pexels.com') throw new Error('Unexpected photo address')
  u.search = '?auto=compress&cs=tinysrgb&w=1500'
  return { id: String(p.id), small: p.src.medium, medium: p.src.large || p.src.medium, full: u.toString(), alt: p.alt || '', by: p.photographer || 'Pexels', page: p.url || 'https://www.pexels.com', site: 'Pexels' }
}
interface PixHit {
  id: number
  pageURL: string
  tags?: string
  webformatURL: string
  largeImageURL?: string
  imageWidth: number
  imageHeight: number
  user?: string
}
const fromPixabay = (p: PixHit): Shot => {
  const full = p.largeImageURL || p.webformatURL
  if (!process.env.PIXABAY_API_BASE && !/(^|\.)pixabay\.com$/.test(new URL(full).hostname)) throw new Error('Unexpected photo address')
  return { id: `b${p.id}`, small: p.webformatURL.replace(/_640(\.\w+)$/, '_340$1'), medium: p.webformatURL, full, alt: p.tags || '', by: p.user || 'Pixabay', page: p.pageURL, site: 'Pixabay' }
}

const pexels = <T>(path: string) => ask<T>(`${PEXELS}${path}`, 'Pexels', { Authorization: pexelsKey() })
const pixabay = (query: Record<string, string>) => ask<{ hits?: PixHit[] }>(`${PIXABAY}/api/?${new URLSearchParams({ key: pixabayKey(), image_type: 'photo', safesearch: 'true', ...query })}`, 'Pixabay').then((r) => r.hits || [])

async function search(q: string, n = 15): Promise<Shot[]> {
  const words = q.slice(0, 80)
  const lists = await Promise.allSettled([
    pexelsKey() ? pexels<{ photos?: Raw[] }>(`/v1/search?query=${encodeURIComponent(words)}&per_page=${n}&locale=en-US`).then((r) => (r.photos || []).filter((p) => Math.min(p.width, p.height) >= 1000 && p.src?.medium).map(fromPexels)) : Promise.resolve([]),
    pixabayKey() ? pixabay({ q: words, per_page: String(Math.max(n, 20)), lang: 'en' }).then((r) => r.filter((p) => Math.min(p.imageWidth, p.imageHeight) >= 1000 && p.webformatURL).map(fromPixabay)) : Promise.resolve([]),
  ])
  const ok = lists.flatMap((l) => (l.status === 'fulfilled' ? [l.value] : []))
  if (!ok.some((l) => l.length)) {
    const bad = lists.find((l) => l.status === 'rejected')
    if (bad) throw (bad as PromiseRejectedResult).reason
  }
  // Take turns, so both sites are seen when both keys are set.
  const out: Shot[] = []
  for (let i = 0; out.length < n && ok.some((l) => l[i]); i++) for (const l of ok) if (l[i] && out.length < n) out.push(l[i])
  return out
}

async function byId(id: string): Promise<Shot> {
  if (id.startsWith('b')) {
    const [hit] = await pixabay({ id: id.slice(1) })
    if (!hit) throw new Error('That photo isn’t there any more. Try another.')
    return fromPixabay(hit)
  }
  return fromPexels(await pexels<Raw>(`/v1/photos/${encodeURIComponent(id)}`))
}

export async function browse(q: string): Promise<StockHit[]> {
  return (await search(q, 24)).map((p) => ({ id: p.id, thumb: p.small, alt: p.alt, by: `${p.by}, ${p.site}` }))
}

/** The picture itself: photo sites may turn away the AI's own downloader. */
async function picture(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: 'no-store' })
  const type = res.headers.get('content-type') || 'image/jpeg'
  if (!res.ok || !type.startsWith('image/')) throw new Error('That photo couldn’t be downloaded. Try another.')
  return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`
}

const RULES = `You choose the photo for an Instagram post by a Toronto consultancy. Readers: Sri Lankan, Indian and Tamil Canadian families.
Pick the photo that best shows what the post is about. When it shows people, prefer South Asian people and natural, real-looking moments over stiff posing.
Never pick: readable text, logos or brand names, watermarks, another country's flag, uniform or money, foreign landmarks unless the post is about that place, sad or embarrassing scenes, children alone, heavy filters.
If the post is about a scam, crime, refusal, debt or illness, pick a photo WITHOUT recognisable faces.
If none of them fits, use pick 0.`
const FACES = `faces: every clearly visible face in the chosen photo as [left, top, width, height] in percent of the photo (0 to 100), from forehead to chin and ear to ear, biggest first, at most 6. [] if there are none.`

/** Looks at pictures (small sizes, so it costs a fraction of a cent). */
async function look(instructions: string, words: string, images: string[], detail: 'low' | 'high'): Promise<Record<string, unknown>> {
  if (!process.env.OPENAI_API_KEY) return {}
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  for (const model of [process.env.OPENAI_NEWS_MODEL, 'gpt-5.6-luna', 'gpt-4.1-mini', 'gpt-4o-mini'].filter(Boolean) as string[]) {
    try {
      const r = await client.chat.completions.create({
        model,
        response_format: { type: 'json_object' },
        max_completion_tokens: 3000,
        ...(/^gpt-5/.test(model) ? { reasoning_effort: 'low' as const } : {}),
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content: [{ type: 'text', text: words }, ...images.flatMap((url, i) => [{ type: 'text' as const, text: `Photo ${i + 1}` }, { type: 'image_url' as const, image_url: { url, detail } }])] },
        ],
      })
      const out = r.choices[0]?.message?.content
      if (out) return parseJson(out)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if ((e as { status?: number })?.status === 404 || /model.*(not found|does not exist|access)/i.test(msg)) continue
      console.error('photo check failed:', msg)
      return {}
    }
  }
  return {}
}

const cleanFaces = (v: unknown): number[][] =>
  (Array.isArray(v) ? v : [])
    .filter((f): f is number[] => Array.isArray(f) && f.length === 4 && f.every((n) => typeof n === 'number' && isFinite(n)))
    .filter(([x, y, w, h]) => w >= 2 && h >= 2 && w <= 90 && h <= 90 && x >= -5 && y >= -5 && x + w <= 105 && y + h <= 105)
    .slice(0, 6)

/** Where the faces are in one picture (a stock photo, an upload or an AI photo). */
export async function findFaces(image: string): Promise<number[][]> {
  return cleanFaces((await look(`Find the faces in the photo. Reply with ONLY JSON: {"faces":[[left,top,width,height]]}. ${FACES}`, 'Where are the faces?', [image], 'high')).faces)
}

async function deliver(p: Shot): Promise<StockPhoto> {
  const [image, faces] = await Promise.all([picture(p.full), picture(p.medium).then(findFaces).catch(() => [])])
  return { id: p.id, image, faces, credit: { name: p.by, url: p.page, site: p.site } }
}

export const useStock = async (id: string): Promise<StockPhoto> => deliver(await byId(id))

/** The best free photo for a post, or null when nothing fits. */
export async function findStock(post: Partial<PostContent>, exclude: string[] = []): Promise<StockPhoto | null> {
  const words = [post.headline, post.support, ...(post.points || [])].filter(Boolean).join('. ').slice(0, 700)
  let searches = (post.photoSearch || []).filter((x) => typeof x === 'string' && x.trim())
  if (!searches.length) {
    // Older posts have no searches saved.
    const r = parseJson(await careful('You write stock photo searches: 2 to 4 plain English words a photographer would tag. The first shows people of South Asian background doing what the post is about, the second shows the thing itself. Reply with ONLY JSON: {"searches":["",""]}', `Department: ${post.category}. Post: ${words}`).catch(() => '{}'))
    searches = (Array.isArray(r.searches) ? r.searches : []).filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
  }
  if (!searches.length) return null
  const lists = await Promise.all(searches.slice(0, 2).map((q) => search(q)))
  const seen = new Set(exclude)
  const picks: { p: Shot; pic: string }[] = []
  const wanted: Shot[] = []
  for (let i = 0; i < 15 && wanted.length < 9; i++) for (const l of lists) if (l[i] && !seen.has(l[i].id) && wanted.length < 9) (seen.add(l[i].id), wanted.push(l[i]))
  const pics = await Promise.allSettled(wanted.map((p) => picture(p.small)))
  pics.forEach((r, i) => r.status === 'fulfilled' && picks.push({ p: wanted[i], pic: r.value }))
  if (!picks.length) return null
  const r = await look(`${RULES}\nReply with ONLY JSON: {"pick":<photo number or 0>}`, `POST: ${words}\nPhoto idea: ${post.scene || searches[0]}`, picks.map((x) => x.pic), 'low')
  const n = Number(r.pick)
  return n >= 1 && n <= picks.length ? deliver(picks[n - 1].p) : null
}
