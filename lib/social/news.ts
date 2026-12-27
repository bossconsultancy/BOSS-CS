import 'server-only'
import { CategoryId } from './brand'

// Free news gathering, no keys: government feeds, Google News and Bing News (Canada).

export interface NewsItem {
  title: string
  publisher: string
  url: string
  date: string // ISO
  snippet: string
  /** The same story at other newsrooms, in case the first can't be opened. */
  also?: string[]
  score?: number
}

/** The audience: South Asian immigrants, Sri Lankan, Indian and Tamil Canadians first. */
const SA = '("Sri Lankan" OR Indian OR Tamil OR "South Asian")'
/** Newsrooms that report rules, dates and numbers properly. */
const PRESS = '(site:cbc.ca OR site:ctvnews.ca OR site:globalnews.ca OR site:thestar.com OR site:cp24.com OR site:toronto.citynews.ca OR site:theglobeandmail.com OR site:financialpost.com)'

/** Searches per department: official rules and trusted newsrooms first, then community news. */
const QUERIES: Record<CategoryId, string[]> = {
  immigration: [
    'site:cicnews.com',
    `(immigration OR IRCC OR "work permit" OR "permanent residence") ${PRESS}`,
    '("Express Entry" OR "super visa" OR "study permit" OR "visitor visa" OR citizenship) Canada (new OR change OR draw OR deadline OR fee)',
    '(India OR "Sri Lanka") Canada (visa OR "study permit" OR "work permit") processing',
  ],
  education: [
    `("international students" OR "study permit" OR college OR tuition) ${PRESS}`,
    '"international students" Canada (cap OR rules OR "work hours" OR PGWP)',
    'Ontario (college OR university) (program OR admission OR scholarship OR tuition) new',
    `${SA} students Canada (college OR university)`,
  ],
  employment: [
    `("minimum wage" OR "job market" OR hiring OR layoffs OR "temporary foreign workers") Ontario ${PRESS}`,
    'Ontario (newcomers OR "foreign credentials" OR "skilled trades") jobs (new OR program OR rules)',
    '"Employment Insurance" OR "Job Bank" OR "employment standards" Canada changes',
    '(Toronto OR Brampton OR Scarborough OR Mississauga) hiring jobs',
  ],
  legal: [
    `("rent increase" OR tenants OR landlords OR "Landlord and Tenant Board") Ontario ${PRESS}`,
    'Ontario new law (takes effect OR "comes into force" OR "January 1")',
    'Ontario ("power of attorney" OR wills OR "consumer protection" OR "real estate rules")',
    '"immigration consultant" (fraud OR charged OR fined) Canada',
  ],
  accounting: [
    `(CRA OR "Canada Revenue Agency" OR "tax changes" OR benefits) ${PRESS}`,
    'CRA (deadline OR "payment dates" OR "tax credit" OR "GST credit" OR "Canada child benefit")',
    'Canada (tax OR CPP OR EI) changes (self-employed OR "small business" OR families)',
  ],
  investment: [
    `("Bank of Canada" OR "interest rate" OR "mortgage rates" OR inflation) ${PRESS}`,
    '(TFSA OR RRSP OR FHSA OR RESP) Canada (limit OR contribution OR rules OR deadline)',
    '("first-time buyers" OR mortgage OR housing) (Toronto OR Ontario) (rules OR rebate OR rate)',
    'rupee Canadian dollar (remittance OR exchange rate)',
  ],
  business: [
    `("small business" OR tariffs OR entrepreneurs) (Ontario OR Canada) ${PRESS}`,
    '"small business" Ontario (grant OR funding OR rebate OR program OR rules)',
    'Canada small business (tax OR payroll OR "credit card fees" OR tariff) new',
  ],
  technology: [
    `(scam OR fraud OR "data breach") (Canada OR Ontario) ${PRESS}`,
    '"Canadian Anti-Fraud Centre" warning',
    '(CRA OR IRCC OR bank OR WhatsApp) scam warning Canada',
    '"small business" (AI OR cybersecurity OR payments) Canada',
  ],
  travel: [
    '("Sri Lanka" OR India OR Thailand OR Malaysia OR Singapore) (visa OR e-visa OR "arrival card" OR "visa-free") travellers',
    '("Air Canada" OR "Air India" OR WestJet) (Toronto OR Pearson) (route OR flights) (India OR Asia OR "Sri Lanka" OR Colombo OR Chennai OR Delhi)',
    '("Canadian travellers" OR "Canadian passport" OR "UK ETA" OR ETIAS) (rules OR visa OR advisory OR fee)',
    `(travel OR flights OR passport) ${PRESS}`,
  ],
}

const CANADA = (dept: string) => `https://api.io.canada.ca/io-server/gc/news/en/v2?dept=${dept}&sort=publishedDate&orderBy=desc&pick=25&format=atom`
const ONTARIO_WORK = 'https://news.ontario.ca/mlitsd/en/rss/news.rss'

/** Government news straight from the source. `only` keeps the releases a family or small business can use. */
const OFFICIAL: Record<CategoryId, { name: string; url: string; only?: RegExp }[]> = {
  immigration: [{ name: 'Government of Canada (IRCC)', url: CANADA('departmentofcitizenshipandimmigration') }],
  education: [
    { name: 'Government of Canada (IRCC)', url: CANADA('departmentofcitizenshipandimmigration'), only: /student|study|graduate|college|university/i },
    { name: 'Government of Canada (ESDC)', url: CANADA('departmentofemploymentandsocialdevelopment'), only: /student|training|apprentice|skills|learning|youth/i },
  ],
  employment: [
    { name: 'Government of Ontario', url: ONTARIO_WORK },
    { name: 'Government of Canada (ESDC)', url: CANADA('departmentofemploymentandsocialdevelopment'), only: /job|work|wage|employ|training|insurance|apprentice|credential/i },
  ],
  legal: [{ name: 'Government of Ontario', url: ONTARIO_WORK, only: /law|legislat|protect|fine|penalt|rights|act\b/i }],
  accounting: [
    { name: 'Canada Revenue Agency', url: CANADA('revenueagency') },
    { name: 'Department of Finance Canada', url: CANADA('departmentfinance'), only: /tax|benefit|credit|gst|rebate/i },
  ],
  investment: [{ name: 'Department of Finance Canada', url: CANADA('departmentfinance'), only: /saving|housing|home|mortgage|rate|bank|tax|benefit/i }],
  business: [
    { name: 'Government of Canada (ISED)', url: CANADA('departmentofindustry'), only: /small business|entrepreneur|loan|funding|business/i },
    { name: 'Department of Finance Canada', url: CANADA('departmentfinance'), only: /business|tariff|employer|tax/i },
  ],
  technology: [{ name: 'Canada Revenue Agency', url: CANADA('revenueagency'), only: /scam|fraud|security|digital|online/i }],
  travel: [{ name: 'Canada Border Services Agency', url: CANADA('canadaborderservicesagency'), only: /travel|border|arriv|passport|holiday|wait/i }],
}

/** Extra searches used by "Find more news". */
const MORE: Record<CategoryId, string[]> = {
  immigration: [
    'Tamil Canadians OR "Sri Lankan Canadians" immigration OR refugees OR sponsorship',
    'Indian students OR workers Canada IRCC news',
    'family sponsorship OR "parents and grandparents" OR "visitor visa" Canada',
    'Canada immigration levels plan',
  ],
  education: [
    'Tamil OR "South Asian" students Toronto OR Scarborough schools OR university',
    'India Canada students study visa news',
    'Ontario colleges programs OR tuition news',
  ],
  employment: [
    'Indian OR "Sri Lankan" OR "South Asian" workers Canada OR "temporary foreign workers"',
    'Brampton OR Scarborough OR Mississauga jobs OR hiring',
    'in-demand jobs Canada OR "minimum wage" Ontario',
  ],
  legal: [
    'Tamil OR "Sri Lankan" OR Indian community Canada court OR law',
    'Ontario tenant rights OR "rent increase guideline"',
    'consumer protection Ontario OR "immigration consultant" fraud',
  ],
  accounting: [
    'newcomers first tax return Canada OR "Canada child benefit"',
    'Canada tax credit benefit payment',
    'self-employed OR gig workers taxes Canada',
  ],
  investment: [
    'Indian OR "South Asian" Canadians homebuyers OR mortgage OR savings',
    'Canada inflation rate OR mortgage rates',
    'RESP OR FHSA newcomers Canada',
  ],
  business: [
    'Tamil OR "South Asian" business Scarborough OR Markham OR Brampton',
    'Canada small business tax OR regulations',
    'India Canada trade OR tariffs small business',
  ],
  technology: [
    'WhatsApp OR phone scam immigrants Canada',
    'phishing scam Canada warning OR "payment fraud"',
    'AI tools small business news',
  ],
  travel: [
    'Air Canada OR "Air India" OR SriLankan OR "Thai Airways" OR "Malaysia Airlines" OR "Singapore Airlines" new route Toronto',
    'Sri Lanka tourism OR "Jaffna" OR "Tamil Nadu tourism" OR Chennai flights',
    'Thailand OR Malaysia OR Singapore visa-free OR "digital arrival card" OR "tourist tax"',
    'UK ETA OR "EU ETIAS" OR "Schengen" travellers Canadians',
    'travel to USA OR UAE OR Australia rules travellers Canada',
    'Mauritius OR Maldives OR Bali tourism news',
  ],
}

const EXCLUDED = /\bosap\b|student loans?/i

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}
const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))
  return m ? decode(m[1]).trim() : ''
}
const strip = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

export function parseRss(xml: string): NewsItem[] {
  const items = xml.split(/<item[^>]*>/).slice(1)
  return items.map((raw) => {
    const block = raw.split('</item>')[0]
    let title = tag(block, 'title')
    const publisher = tag(block, 'source') || (title.includes(' - ') ? title.split(' - ').pop()! : '')
    if (publisher && title.endsWith(` - ${publisher}`)) title = title.slice(0, -(publisher.length + 3))
    const pub = tag(block, 'pubDate')
    const d = pub ? new Date(pub) : null
    const snippet = strip(tag(block, 'description')).replace(title, '').replace(publisher, '').trim()
    return {
      title,
      publisher,
      url: tag(block, 'link'),
      date: d && !isNaN(+d) ? d.toISOString() : '',
      snippet: snippet.slice(0, 280),
    }
  })
}

/** Government feeds are Atom, not RSS. */
export function parseAtom(xml: string, publisher: string): NewsItem[] {
  return xml.split(/<entry[^>]*>/).slice(1).map((raw) => {
    const block = raw.split('</entry>')[0]
    const link = block.match(/<link[^>]*href=["']([^"']+)["']/i)?.[1] || tag(block, 'link') || tag(block, 'id')
    const d = new Date(tag(block, 'published') || tag(block, 'updated') || tag(block, 'publishedDate'))
    return { title: strip(tag(block, 'title')), publisher, url: decode(link), date: isNaN(+d) ? '' : d.toISOString(), snippet: strip(decode(tag(block, 'summary') || tag(block, 'content'))).slice(0, 400) }
  })
}

const RSS_BASE = process.env.NEWS_RSS_BASE || 'https://news.google.com/rss/search'
const BING_BASE = process.env.NEWS_BING_BASE || 'https://www.bing.com/news/search'

async function text(url: string, ms = 9000): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BOSS Designs news reader)' }, cache: 'no-store', signal: AbortSignal.timeout(ms) })
  if (!res.ok) throw new Error(`News feed ${res.status}`)
  return res.text()
}

async function google(q: string, days: number): Promise<NewsItem[]> {
  return parseRss(await text(`${RSS_BASE}?q=${encodeURIComponent(`${q} when:${days}d`)}&hl=en-CA&gl=CA&ceid=CA:en`))
}

/** Second news source. Its links carry the real address, so the article can nearly always be opened. */
export async function bing(q: string): Promise<NewsItem[]> {
  const items = parseRss((await text(`${BING_BASE}?q=${encodeURIComponent(q)}&format=rss&cc=ca&setlang=en-ca`)).replace(/<(\/?)News:Source>/gi, '<$1source>'))
  return items.map((i) => {
    try {
      const real = new URL(i.url).searchParams.get('url')
      return real && /^https?:\/\//.test(real) ? { ...i, url: real } : i
    } catch {
      return i
    }
  })
}

async function official(f: { name: string; url: string; only?: RegExp }): Promise<NewsItem[]> {
  const base = process.env.NEWS_OFFICIAL_BASE // tests only
  const xml = await text(base ? `${base}?u=${encodeURIComponent(f.url)}` : f.url)
  const items = /<entry[\s>]/.test(xml) ? parseAtom(xml, f.name) : parseRss(xml).map((i) => ({ ...i, publisher: f.name }))
  return items.filter((i) => !f.only || f.only.test(`${i.title} ${i.snippet}`))
}

/* ---------- choosing the best, not just the newest ---------- */

const OFFICIAL_NAMES = /government of|canada revenue agency|department of|border services|canada\.ca|ontario newsroom|bank of canada|anti-fraud centre|ircc/i
const TRUSTED = /\bcbc\b|ctv|global news|globe and mail|toronto star|cp24|citynews|cic news|financial post|national post|bnn|canadian press|reuters|associated press|\bbbc\b|the hindu\b|times of india|hindustan times|economic times|tamil guardian|daily mirror|news ?first|new canadian media|pie news|university affairs|blogto|now toronto|investment executive|moneysense/i
const WEAK = /newswire|prnewswire|globenewswire|openpr|ein presswire|business wire|medium\.com|linkedin|youtube|facebook|law (firm|office)|immigration (services|consult)|visa ?(hq|guide|place)|yocket|leverage edu|shiksha|studyabroad/i
const JUNK = /\b(top|best) \d+\b|\d+ (best|top|highest)|highest[- ]paying|horoscope|\bnhl\b|\bnba\b|cricket|world cup|\bipl\b|box office|shares (fall|rise|jump|drop)|stock(s)? to|market size|market report|cagr|murder|homicide|shooting|stabb|sexual|killed|dies\b|obituary|opinion:|letters?:|editorial:|podcast|photos:|watch:|live updates|quiz/i
const USEFUL = /\b(new|change[sd]?|rules?|deadline|fees?|cost|cap|limit|draw|invit|appl(y|ication)|eligib|benefit|payment|credit|rebate|refund|grant|funding|increase|raise[sd]?|cut|extend|extension|launch|opens?|closes?|starts?|effective|begin|announce|warn|scam|permit|visa|wage|rate|processing|backlog|requirement|program)/gi
const PEOPLE = /sri lanka|tamil|india|south asian|newcomer|immigrant|international student|scarborough|brampton|markham|mississauga|toronto|gta\b|ontario|colombo|chennai|jaffna/gi

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was', 'has', 'have', 'will', 'new', 'canada', 'canadian', 'ontario', 'what', 'how', 'why', 'after', 'over', 'says', 'its', 'you', 'your', 'can', 'who', 'about'])
const words = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)))
/** How much two headlines share, 0 to 1. */
export function alike(a: string, b: string): number {
  const x = words(a), y = words(b)
  if (!x.size || !y.size) return 0
  let n = 0
  x.forEach((w) => y.has(w) && n++)
  return n / Math.min(x.size, y.size)
}

export function scoreNews(i: NewsItem, outlets = 1, now = Date.now()): number {
  const t = `${i.title} ${i.snippet}`
  const days = i.date ? Math.max(0, (now - +new Date(i.date)) / 86400_000) : 15
  let s = OFFICIAL_NAMES.test(i.publisher) ? 26 : TRUSTED.test(i.publisher) ? 22 : WEAK.test(i.publisher) ? -14 : 6
  s += Math.max(0, 20 - days)
  s += Math.min(18, new Set((i.title.match(USEFUL) || []).map((w) => w.toLowerCase())).size * 6)
  s += Math.min(12, new Set((t.match(PEOPLE) || []).map((w) => w.toLowerCase())).size * 5)
  s += /\d/.test(i.title) ? 4 : 0
  s += Math.min(12, (outlets - 1) * 4) // several newsrooms on it means it matters
  if (JUNK.test(i.title)) s -= 80
  return s
}

/** The strongest recent stories for a department, one entry per story. */
export async function departmentNews(dept: CategoryId, opts: { more?: boolean; exclude?: string[]; max?: number } = {}): Promise<NewsItem[]> {
  const max = opts.max ?? 14
  const days = opts.more ? 45 : 21
  const queries = opts.more ? [...MORE[dept], ...QUERIES[dept]] : QUERIES[dept]
  const plain = queries.filter((q) => !q.includes('site:')).slice(0, 2)
  const results = await Promise.allSettled([...OFFICIAL[dept].map(official), ...queries.map((q) => google(q, days)), ...plain.map((q) => bing(q.includes('Canada') || dept === 'travel' ? q : `${q} Canada`))])
  const all = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  if (!all.length && results.every((r) => r.status === 'rejected')) throw new Error('Couldn’t reach the news feeds right now.')
  const cutoff = Date.now() - days * 86400_000
  const skip = opts.exclude || []
  const fresh = all
    .filter((i) => i.title && /^https?:\/\//.test(i.url) && !EXCLUDED.test(`${i.title} ${i.snippet}`))
    .filter((i) => !i.date || +new Date(i.date) >= cutoff)
    .filter((i) => !skip.includes(i.url) && !skip.some((x) => !/^https?:/.test(x) && alike(x, i.title) > 0.6))
  // The same story from several newsrooms becomes one, told by the best of them.
  const stories: { best: NewsItem; all: NewsItem[] }[] = []
  for (const i of fresh.sort((a, b) => scoreNews(b) - scoreNews(a))) {
    const same = stories.find((x) => alike(x.best.title, i.title) >= 0.6)
    if (same) same.all.push(i)
    else stories.push({ best: i, all: [i] })
  }
  return stories
    .map((x) => {
      const outlets = new Set(x.all.map((i) => i.publisher.toLowerCase())).size
      return { ...x.best, also: x.all.slice(1, 4).map((i) => i.url), score: scoreNews(x.best, outlets) }
    })
    .filter((i) => i.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
}

export function shortDate(iso: string): string {
  if (!iso) return ''
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso))
}
