import 'server-only'
import { unstable_cache } from 'next/cache'
import { CATEGORIES, CategoryId, isCategoryId } from './brand'
import { Idea, Source } from './ideas'
import { alike, bing, departmentNews, NewsItem, shortDate } from './news'
import { careful, parseJson, textProvider } from './openai'
import { articleDetails } from './article'
import { supported } from './facts'

// 1. news.ts gathers and ranks the stories (free). 2. The best ones are opened and read (free).
// 3. One AI call per department picks from the full stories, and says no to weak ones.

const KINDS = ['news', 'deadline', 'seasonal', 'evergreen'] as const

/** Topics the client has permanently excluded. */
const EXCLUDED = /\bosap\b|student loans?/i

function todayToronto(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', dateStyle: 'full' }).format(new Date())
}

const SYSTEM = `You are the news editor for BOSS Consultancy Services in Scarborough, Toronto. You choose which news stories become Instagram posts.
READERS: South Asian immigrant families in the GTA, above all Sri Lankan, Indian and Tamil Canadians: newcomers, students, workers, parents, small business owners.
You get numbered stories, most with the text of the article. Score each 0 to 10 for how useful a post about it would be to these readers:
- 9-10: a rule, fee, date, benefit, rate or programme changed and many of them must act or will gain or lose money.
- 7-8: clear, useful news with specifics (who, how much, when, what to do), or a scam warning with real details.
- 4-6: only mildly relevant, vague, or has few concrete facts.
- 0-3: no link to them, politics, opinion, crime, celebrity, company earnings, an advertisement, or a listicle.
A government release about a minister's visit, a small local grant to one organisation, or an appointment is 3 or less. Two stories about the same thing: keep the better one, score the other 0.
A story marked HEADLINE ONLY can score 6 at most.
Return every story scoring 6 or more, best first, up to the number asked for. FEWER GOOD STORIES IS BETTER than filling the list. An empty list is allowed.
For each:
- facts: 4 to 8 facts taken from the article. Each stands alone and is specific: amounts, dates, percentages, who qualifies, conditions, what changes from what to what, how to apply. Copy figures exactly. Under 20 words each. No opinions, no quotes about being "pleased", never a fact that isn't in the text. HEADLINE ONLY stories: only what the headline says.
- Say "proposed" when it isn't final.
- BOSS is not a law firm, licensed immigration consultant, CPA or financial adviser: never promise results. Never mention OSAP or student loans.
Reply with ONLY JSON: {"ideas":[{"item":<story number>,"score":<0-10>,"kind":"news|deadline|seasonal","topic":"what happened, factual, max 14 words","summary":"2 sentences: what changed and for whom","whyNow":"1 sentence: what it means for these families","angle":"1 sentence: what the post should tell them to do","headline":"post headline, 3-8 plain words that say the news","facts":["..."]}]}`

/** Extra editorial focus per department. */
const FOCUS: Partial<Record<CategoryId, string>> = {
  immigration: 'Prioritise news about Indian, Sri Lankan and Tamil applicants: processing times from India/Sri Lanka, study/work permits for Indian students, family sponsorship, Tamil refugee or community stories, Express Entry draws.',
  employment: 'Prioritise jobs and work news for South Asian newcomers: foreign credentials, in-demand jobs, hiring in Scarborough/Brampton/Mississauga, international student work rules.',
  education: 'Prioritise news for Indian, Sri Lankan and Tamil students and families: study permits, caps, college programs, scholarships.',
  travel:
    'BOSS clients are largely Tamil families in the GTA. Pick TOURISM news about the places they travel to and have family in: Sri Lanka, India (especially Tamil Nadu), Thailand, Malaysia, Singapore, Mauritius, Maldives, the UK, Germany, France, Switzerland, the UAE, the USA and Australia — new visa rules, visa-free or e-visa schemes, arrival cards, tourist taxes, new flight routes from Toronto, festivals and seasonal travel. Skip airline business/earnings news, accidents and politics.',
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

function sourceOf(n: NewsItem): Source {
  let host = 'news'
  try {
    host = new URL(n.url).hostname.replace(/^www\./, '')
  } catch {}
  return { title: n.publisher || host, url: n.url }
}

function fallbackIdeas(dept: CategoryId, news: (NewsItem & { text?: string })[], count: number): Idea[] {
  const c = CATEGORIES[dept]
  return news.slice(0, count).map((n, i) => ({
    id: `${dept}-${Date.now().toString(36)}-${i}`,
    department: dept,
    kind: 'news',
    topic: n.title,
    summary: n.snippet || `${n.publisher || 'News'} reported this${n.date ? ` on ${shortDate(n.date)}` : ''}.`,
    whyNow: '',
    angle: `Questions about this? ${c.sampleSupport}`,
    headline: c.sampleHeadline.replace(/\n/g, ' '),
    postType: 'informational',
    date: shortDate(n.date),
    sources: [sourceOf(n)],
    verified: (n.text || '').length > 500,
    details: n.text || undefined,
  }))
}

interface Read extends NewsItem {
  text: string
}

/** Opens a story; if that newsroom blocks us, tries the same story elsewhere. */
async function open(n: NewsItem): Promise<Read> {
  const first = await articleDetails(n.url, 7000).catch(() => ({ url: n.url, text: '' }))
  if (first.text.length > 500) return { ...n, url: first.url, text: first.text }
  const others = [...(n.also || [])]
  const found = await bing(n.title).catch(() => [])
  others.push(...found.filter((x) => alike(x.title, n.title) >= 0.6).map((x) => x.url))
  for (const url of others.filter((u) => u !== n.url).slice(0, 2)) {
    const r = await articleDetails(url, 7000).catch(() => ({ url, text: '' }))
    if (r.text.length > 500) {
      const from = found.find((x) => x.url === url)?.publisher
      return { ...n, url: r.url, publisher: from || new URL(r.url).hostname.replace(/^www\./, ''), text: r.text }
    }
  }
  return { ...n, url: first.url, text: first.text }
}

/** Reads several at a time, and stops waiting before the server would time out. */
async function readAll(news: NewsItem[], ms = 40_000): Promise<Read[]> {
  const out: Read[] = news.map((n) => ({ ...n, text: '' }))
  let next = 0
  const worker = async () => {
    while (next < news.length) {
      const i = next++
      out[i] = await open(news[i]).catch(() => out[i])
    }
  }
  await Promise.race([Promise.all(Array.from({ length: 4 }, worker)), new Promise((r) => setTimeout(r, ms))])
  return [...out]
}

async function pickIdeas(dept: CategoryId, count = 4, opts: { more?: boolean; exclude?: string[] } = {}): Promise<Idea[]> {
  const news = await departmentNews(dept, { ...opts, max: 9 })
  if (!news.length) return []
  const read = (await readAll(news)).sort((a, b) => Number(b.text.length > 500) - Number(a.text.length > 500))
  if (!textProvider()) return fallbackIdeas(dept, read, count)

  const c = CATEGORIES[dept]
  const list = read
    .map((n, i) => `### ${i + 1}. ${n.title}\n${n.publisher || 'unknown source'}${n.date ? `, ${shortDate(n.date)}` : ''}\n${n.text.length > 500 ? n.text.slice(0, 2000) : `HEADLINE ONLY. ${n.snippet}`}`)
    .join('\n\n')
  const user = `Today is ${todayToronto()}. Department: ${c.name}.${FOCUS[dept] ? `\nFocus: ${FOCUS[dept]}` : ''}
Choose up to ${count}.

STORIES:
${list}`

  const parsed = parseJson(await careful(SYSTEM, user))
  if (!Array.isArray(parsed.ideas)) return fallbackIdeas(dept, read, count) // unreadable reply; an empty list is a real answer
  const used = new Set<number>()
  return (parsed.ideas as Record<string, unknown>[])
    .map((r, i): Idea | null => {
      const idx = Number(r?.item) - 1
      const item = read[idx]
      const topic = str(r?.topic)
      if (!item || !topic || used.has(idx) || !(Number(r.score) >= 6)) return null
      used.add(idx)
      const source = `${item.title}\n${item.snippet}\n${item.text}`
      const ok = (x: string) => supported(x, source)
      const kind = str(r.kind)
      const headline = str(r.headline)
      return {
        id: `${dept}-${Date.now().toString(36)}-${i}`,
        department: dept,
        kind: (KINDS as readonly string[]).includes(kind) && kind !== 'evergreen' ? (kind as Idea['kind']) : 'news',
        topic: ok(topic) ? topic : item.title,
        summary: ok(str(r.summary)) ? str(r.summary) : item.text.split('\n')[0].slice(0, 280),
        whyNow: ok(str(r.whyNow)) ? str(r.whyNow) : '',
        angle: str(r.angle),
        headline: ok(headline) ? headline : item.title,
        postType: 'informational',
        date: shortDate(item.date),
        sources: [sourceOf(item)],
        verified: item.text.length > 500,
        details: item.text || undefined,
        facts: (Array.isArray(r.facts) ? r.facts : []).map(str).filter((f) => f && ok(f)).slice(0, 8),
      }
    })
    .filter((x): x is Idea => Boolean(x))
    .filter((x) => !EXCLUDED.test(`${x.topic} ${x.summary} ${x.angle} ${x.headline}`))
    .slice(0, count)
}

/** Clearly-labelled sample ideas so the UI works without any setup. */
export function sampleIdeas(dept: CategoryId): Idea[] {
  const c = CATEGORIES[dept]
  return [
    {
      id: `${dept}-sample-1`,
      department: dept,
      kind: 'evergreen',
      topic: `Sample idea: ${c.short} support for GTA families`,
      summary: 'This is a sample idea shown because live news isn’t switched on yet.',
      whyNow: '',
      angle: c.sampleSupport,
      headline: c.sampleHeadline.replace(/\n/g, ' '),
      postType: 'service',
      date: '',
      sources: [],
      verified: false,
    },
  ]
}

export function parseDepartments(v: unknown): CategoryId[] {
  if (!Array.isArray(v)) return []
  return Array.from(new Set(v.filter(isCategoryId))).slice(0, 9)
}

const NOTHING = 'no strong stories'

export async function researchDepartment(dept: CategoryId, count = 4, opts: { more?: boolean; exclude?: string[] } = {}): Promise<Idea[]> {
  if (opts.more) return pickIdeas(dept, count, opts)
  // One scan serves the whole team for 3 hours. An empty result isn't kept, so the next click tries again.
  const scan = unstable_cache(
    async () => {
      const ideas = await pickIdeas(dept, count)
      if (!ideas.length) throw new Error(NOTHING)
      return ideas
    },
    ['department-news-1', dept, String(count)],
    { revalidate: 3 * 3600 }
  )
  try {
    return await scan()
  } catch (e) {
    if (e instanceof Error && e.message === NOTHING) return []
    throw e
  }
}
