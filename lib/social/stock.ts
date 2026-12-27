import 'server-only'
import OpenAI from 'openai'
import { careful, parseJson } from './openai'
import type { PostContent } from './post'

// Free stock photos from Pexels (PEXELS_API_KEY, 200 searches an hour). A small vision model looks at the
// thumbnails, picks the one that fits the story and says where the faces are, so the design never cuts them.

const API = process.env.PEXELS_API_BASE || 'https://api.pexels.com'
const key = () => (process.env.PEXELS_API_KEY || '').trim()
export const stockReady = () => Boolean(key())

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
  credit: { name: string; url: string }
}

async function pexels<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: key() }, next: { revalidate: 86_400 }, signal: AbortSignal.timeout(12_000) })
  if (res.status === 401 || res.status === 403) throw new Error('Pexels didn’t accept the key. Check PEXELS_API_KEY in Vercel.')
  if (res.status === 429) throw new Error('The free photo limit is used up for now. Try again in an hour.')
  if (!res.ok) throw new Error(`Pexels answered ${res.status}. Try again.`)
  return res.json() as Promise<T>
}

async function search(q: string, n = 15): Promise<Raw[]> {
  const r = await pexels<{ photos?: Raw[] }>(`/v1/search?query=${encodeURIComponent(q.slice(0, 80))}&per_page=${n}&locale=en-US`)
  return (r.photos || []).filter((p) => Math.min(p.width, p.height) >= 1000 && p.src?.medium)
}

export async function browse(q: string): Promise<StockHit[]> {
  return (await search(q, 24)).map((p) => ({ id: String(p.id), thumb: p.src.medium, alt: p.alt || '', by: p.photographer || '' }))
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

async function deliver(p: Raw, faces: number[][]): Promise<StockPhoto> {
  const u = new URL(p.src.original || p.src.large2x)
  if (!process.env.PEXELS_API_BASE && u.hostname !== 'images.pexels.com') throw new Error('Unexpected photo address')
  u.search = '?auto=compress&cs=tinysrgb&w=1500'
  const res = await fetch(u, { signal: AbortSignal.timeout(20_000), cache: 'no-store' })
  if (!res.ok) throw new Error('That photo couldn’t be downloaded. Try another.')
  const type = res.headers.get('content-type') || 'image/jpeg'
  if (!type.startsWith('image/')) throw new Error('That photo couldn’t be downloaded. Try another.')
  return { id: String(p.id), image: `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`, faces, credit: { name: p.photographer || 'Pexels', url: p.url || 'https://www.pexels.com' } }
}

export async function useStock(id: string): Promise<StockPhoto> {
  const p = await pexels<Raw>(`/v1/photos/${encodeURIComponent(id)}`)
  return deliver(p, await findFaces(p.src.large || p.src.medium))
}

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
  const picks: Raw[] = []
  for (let i = 0; i < 15 && picks.length < 9; i++) for (const l of lists) if (l[i] && !seen.has(String(l[i].id)) && picks.length < 9) (seen.add(String(l[i].id)), picks.push(l[i]))
  if (!picks.length) return null
  const r = await look(`${RULES}\nReply with ONLY JSON: {"pick":<photo number or 0>}`, `POST: ${words}\nPhoto idea: ${post.scene || searches[0]}`, picks.map((p) => p.src.medium), 'low')
  const n = Number(r.pick)
  if (!(n >= 1 && n <= picks.length)) return null
  const p = picks[n - 1]
  return deliver(p, await findFaces(p.src.large || p.src.medium))
}
