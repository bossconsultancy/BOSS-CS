import { classifyTopic } from '@/lib/social/classify'
import { CATEGORIES } from '@/lib/social/brand'
import type { PostStat, Results } from './resultTypes'

// The marketing brain of the Results page. Everything here is arithmetic on BOSS's own posts, so it's exact and free.
// A difference is only called a finding when it's unlikely to be luck, and small samples are labelled "early sign".

const DAY = 86_400_000
export type Tone = 'good' | 'watch' | 'fix'
export interface Finding {
  id: string
  tone: Tone
  title: string
  proof: string
  action: string
  sure: 'strong' | 'early'
  /** Higher comes first in "Do this next". */
  weight: number
}
export interface Group {
  name: string
  n: number
  /** Views compared with the account's usual post (1 = usual). */
  times: number
}
export interface Score {
  name: string
  value: string
  tone: Tone | null
  note: string
}
export interface Insights {
  scores: Score[]
  findings: Finding[]
  formats: Group[]
  topics: Group[]
  heat: { day: string; cells: (Group | null)[] }[]
  parts: string[]
  /** Of every 100 reel views. */
  funnel: { leave: number; stay: number; react: number } | null
  sample: number
}

/* Yardsticks, rounded from 2026 studies. Instagram publishes none itself.
   Skip rate: 140,000 business reels average about 60 to 66%; several guides call 40 to 50% healthy.
   Reactions: the median reel gets about 2.4 likes per 100 views (135 audited accounts). */
export const YARD = { skipGood: 50, skipBad: 66, reactGood: 3, reactBad: 1.5 }

export const median = (a: number[]) => {
  if (!a.length) return 0
  const s = [...a].sort((x, y) => x - y)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
/** Rank-sum test: how far two groups are from "same by luck". About 2 or more is convincing. */
function gap(a: number[], b: number[]): number {
  const all = [...a.map((v) => ({ v, a: true })), ...b.map((v) => ({ v, a: false }))].sort((x, y) => x.v - y.v)
  let sum = 0
  for (let i = 0; i < all.length; ) {
    let j = i
    while (j < all.length && all[j].v === all[i].v) j++
    for (let k = i; k < j; k++) if (all[k].a) sum += (i + j + 1) / 2
    i = j
  }
  const [n, m] = [a.length, b.length]
  const sd = Math.sqrt((n * m * (n + m + 1)) / 12)
  return sd ? (sum - (n * (n + m + 1)) / 2) / sd : 0
}

const PARTS = ['Morning', 'Midday', 'Afternoon', 'Evening', 'Night']
const PART_HOURS: Record<string, string> = { Morning: '5 to 11 am', Midday: '11 am to 3 pm', Afternoon: '3 to 6 pm', Evening: '6 to 11 pm', Night: '11 pm to 5 am' }
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', weekday: 'long', hour: 'numeric', hourCycle: 'h23' })
export function slot(at: number): { day: string; part: string } {
  const f = clock.formatToParts(at)
  const h = Number(f.find((x) => x.type === 'hour')?.value)
  return { day: f.find((x) => x.type === 'weekday')?.value || '', part: h < 5 ? 'Night' : h < 11 ? 'Morning' : h < 15 ? 'Midday' : h < 18 ? 'Afternoon' : h < 23 ? 'Evening' : 'Night' }
}

const TA_TOPIC: [RegExp, string][] = [
  [/குடிவரவு|விசா|குடியுரிமை|வதிவிட|ஸ்பான்சர்/, 'immigration'],
  [/கல்வி|கல்லூரி|மாணவ|படிப்பு/, 'education'],
  [/வேலை|தொழில் வாய்ப்பு|ரெசுமே/, 'employment'],
  [/வரி|கணக்கு/, 'accounting'],
  [/பயண|விமான/, 'travel'],
  [/முதலீ|சேமிப்பு|காப்பீடு/, 'investment'],
  [/வணிக|வியாபார/, 'business'],
  [/சட்ட|நோட்டரி/, 'legal'],
]
export function topicOf(p: PostStat): string | null {
  const c = classifyTopic(p.text)
  const id = c.confidence !== 'low' ? c.category : TA_TOPIC.find(([re]) => re.test(p.text))?.[1]
  return id ? (CATEGORIES[id as keyof typeof CATEGORIES]?.name ?? null) : null
}

const x1 = (n: number) => (n >= 10 ? String(Math.round(n)) : n.toFixed(1))
export const reactions = (p: PostStat) => (p.likes || 0) + (p.comments || 0) + (p.shares || 0) + (p.saved || 0)
const mean = (l: PostStat[], k: 'watch' | 'skip') => {
  const s = l.filter((p) => p[k] !== undefined && p.views)
  const w = s.reduce((t, p) => t + p.views!, 0)
  return w ? s.reduce((t, p) => t + p[k]! * p.views!, 0) / w : null
}

export function analyse(r: Results, acct: string, period: number, now = Date.now()): Insights {
  const accts = r.accounts.filter((a) => !acct || a.id === acct)
  const mine = r.posts.filter((p) => (!acct || p.acct === acct) && p.kind !== 'story')
  const recent = mine.filter((p) => p.at >= now - period * DAY)
  // Learning uses six months of posts that have had two days to collect views.
  const all = mine.filter((p) => p.views && p.at < now - 2 * DAY && p.at > now - 183 * DAY)
  // Views are compared with what's normal for that account, so the biggest account doesn't decide everything.
  const usual = Object.fromEntries(accts.map((a) => [a.id, median(all.filter((p) => p.acct === a.id).map((p) => p.views!)) || 1]))
  const rel = (p: PostStat) => p.views! / usual[p.acct]
  const times = (l: PostStat[]) => median(l.map(rel))
  const findings: Finding[] = []
  const add = (f: Finding) => findings.push(f)

  /** Compares two kinds of posts; null when it could be luck. */
  const duel = (a: PostStat[], b: PostStat[], strong = 2.4, early = 1.8) => {
    if (a.length < 5 || b.length < 5) return null
    const z = gap(a.map(rel), b.map(rel))
    const [hi, lo] = [times(a), times(b)]
    const ratio = lo ? hi / lo : 1
    if (Math.abs(z) < early || Math.abs(Math.log(ratio)) < Math.log(1.12) || Math.sign(z) !== Math.sign(Math.log(ratio))) return null
    return { ratio, sure: Math.abs(z) >= strong && Math.min(a.length, b.length) >= 8 ? ('strong' as const) : ('early' as const) }
  }
  const group = (key: (p: PostStat) => string | null) => {
    const m = new Map<string, PostStat[]>()
    for (const p of all) {
      const k = key(p)
      if (k) m.set(k, [...(m.get(k) || []), p])
    }
    return m
  }
  const chart = (m: Map<string, PostStat[]>, least = 3): Group[] => [...m].filter(([, l]) => l.length >= least).map(([name, l]) => ({ name, n: l.length, times: times(l) })).sort((a, b) => b.times - a.times)
  /** Looks through many groups, so it asks for stronger proof than one comparison. */
  const standout = (m: Map<string, PostStat[]>, way: 1 | -1) =>
    [...m]
      .map(([name, l]) => ({ name, n: l.length, d: duel(l, all.filter((p) => !l.includes(p)), 3, 2.35) }))
      .filter((g) => g.d && (way > 0 ? g.d.ratio > 1 : g.d.ratio < 1))
      .sort((a, b) => way * (b.d!.ratio - a.d!.ratio))[0]

  /* 1. The opening seconds */
  const reels = recent.filter((p) => p.kind === 'reel')
  const skip = mean(reels, 'skip') ?? mean(all.filter((p) => p.kind === 'reel'), 'skip')
  const watch = mean(reels, 'watch') ?? mean(all.filter((p) => p.kind === 'reel'), 'watch')
  const skipTone: Tone | null = skip === null ? null : skip <= YARD.skipGood ? 'good' : skip <= YARD.skipBad ? 'watch' : 'fix'
  if (skip !== null && skipTone) {
    const s = Math.round(skip)
    const bestHook = all.filter((p) => p.kind === 'reel' && p.skip !== undefined && p.views! >= 50).sort((a, b) => a.skip! - b.skip!)[0]
    const eg = bestHook ? ` Your best opening kept ${100 - bestHook.skip!}%: “${bestHook.text.split('\n')[0].slice(0, 60)}”.` : ''
    if (skipTone === 'good') add({ id: 'hook', tone: 'good', title: 'Your openings hold people', proof: `Only ${s}% leave in the first 3 seconds. Business reels average about 60 to 66%.`, action: `Keep opening this way.${eg}`, sure: 'strong', weight: 40 })
    else add({ id: 'hook', tone: skipTone, title: skipTone === 'fix' ? 'People leave before you start talking' : 'The first 3 seconds can be stronger', proof: `${s} of every 100 viewers leave in the first 3 seconds. Business reels average about 60 to 66%.`, action: `Start with the benefit or the question, spoken and written on screen in the first second. No logo, greeting or slow intro.${eg}`, sure: 'strong', weight: skipTone === 'fix' ? 100 : 70 })
  }
  const hooks = all.filter((p) => p.skip !== undefined && p.views! >= 50).sort((a, b) => a.skip! - b.skip!)
  if (hooks.length >= 15) {
    const third = Math.floor(hooks.length / 3)
    const d = duel(hooks.slice(0, third), hooks.slice(-third))
    if (d && d.ratio > 1) add({ id: 'hookpays', tone: 'good', title: `Strong openings get ${x1(d.ratio)}× the views`, proof: `Your ${third} best openings against your ${third} weakest.`, action: 'Film two or three openings for each reel and keep the strongest.', sure: d.sure, weight: 55 })
  }

  /* 2. Do people react */
  const vv = recent.reduce((t, p) => t + (p.views || 0), 0)
  const react = vv ? (recent.reduce((t, p) => t + reactions(p), 0) / vv) * 100 : null
  const reactTone: Tone | null = react === null || vv < 200 ? null : react >= YARD.reactGood ? 'good' : react >= YARD.reactBad ? 'watch' : 'fix'
  if (react !== null && reactTone === 'good') add({ id: 'react', tone: 'good', title: 'People who watch do react', proof: `${react.toFixed(1)} likes, comments, shares and saves per 100 views. The typical reel gets about 2.4 likes.`, action: 'Your content is good enough. Put the effort into getting it seen: better openings and more posts.', sure: 'strong', weight: 45 })
  else if (react !== null && reactTone) add({ id: 'react', tone: reactTone, title: 'Few viewers react', proof: `${react.toFixed(1)} likes, comments, shares and saves per 100 views. The typical reel gets about 2.4 likes alone.`, action: 'End every post with one easy question or a reason to save it: “Comment VISA for the checklist”, “Save this for tax time”.', sure: 'strong', weight: reactTone === 'fix' ? 80 : 60 })
  const talk = recent.reduce((t, p) => t + (p.comments || 0), 0)
  if (recent.length >= 5 && talk < recent.length * 0.5) add({ id: 'talk', tone: 'watch', title: 'Almost no conversation', proof: `${talk} comment${talk === 1 ? '' : 's'} on ${recent.length} posts in ${period} days.`, action: 'Ask a question people can answer in one word, and answer every comment the same day from the Inbox.', sure: 'strong', weight: 50 })

  /* 3. Format, language, topic, timing */
  const reelsAll = all.filter((p) => p.kind === 'reel')
  const rest = all.filter((p) => p.kind !== 'reel')
  const f = duel(reelsAll, rest)
  if (f) {
    const up = f.ratio > 1
    const t = up ? f.ratio : 1 / f.ratio
    const share = recent.length ? Math.round((reels.length / recent.length) * 100) : 0
    add({ id: 'format', tone: 'good', title: `${up ? 'Reels' : 'Photo posts'} get ${x1(t)}× the views`, proof: `${reelsAll.length} reels against ${rest.length} photo posts.`, action: up ? (share < 60 ? `Only ${share}% of your recent posts are reels. Turn your best photo posts into short reels.` : 'Keep reels as the main format. Use carousels for lists people save.') : 'Keep photo posts as the main format, and test shorter reels.', sure: f.sure, weight: up && share < 60 ? 75 : 48 })
  }
  const ta = all.filter((p) => p.lang === 'ta')
  const en = all.filter((p) => p.lang === 'en')
  const l = duel(ta, en)
  if (l) {
    const up = l.ratio > 1
    const share = recent.length ? Math.round((recent.filter((p) => p.lang === 'ta').length / recent.length) * 100) : 0
    add({ id: 'language', tone: 'good', title: `${up ? 'Tamil' : 'English'} captions get ${x1(up ? l.ratio : 1 / l.ratio)}× the views`, proof: `${ta.length} posts in Tamil, ${en.length} in English.`, action: up ? `${share}% of your recent posts are in Tamil. Make more, and repeat your best English posts in Tamil.` : 'Lead with English, and keep Tamil for topics your Tamil community asks about.', sure: l.sure, weight: 58 })
  }
  const topics = group(topicOf)
  const tUp = standout(topics, 1)
  const tDown = standout(topics, -1)
  if (tUp) add({ id: 'topic', tone: 'good', title: `${tUp.name} is your strongest topic`, proof: `${x1(tUp.d!.ratio)}× the views of your other posts, from ${tUp.n} posts.`, action: 'Make it a weekly series with the same look and name, so people know to come back.', sure: tUp.d!.sure, weight: 62 })
  if (tDown) add({ id: 'topicdown', tone: 'watch', title: `${tDown.name} posts are not landing`, proof: `${Math.round((1 - tDown.d!.ratio) * 100)}% fewer views than your other posts, from ${tDown.n} posts.`, action: 'Tell one person’s story or answer one question instead of listing the service.', sure: tDown.d!.sure, weight: 46 })
  const parts = group((p) => slot(p.at).part)
  const pUp = standout(parts, 1)
  const pDown = standout(parts, -1)
  if (pUp) add({ id: 'time', tone: 'good', title: `${pUp.name} posts do best`, proof: `${x1(pUp.d!.ratio)}× the views of other times, from ${pUp.n} posts (${PART_HOURS[pUp.name]}, Toronto).`, action: `Schedule your most important post of the week for ${PART_HOURS[pUp.name]}.`, sure: pUp.d!.sure, weight: 52 })
  if (pDown) add({ id: 'timedown', tone: 'watch', title: `${pDown.name} posts get lost`, proof: `${Math.round((1 - pDown.d!.ratio) * 100)}% fewer views, from ${pDown.n} posts (${PART_HOURS[pDown.name]}).`, action: pUp ? `Move them to ${PART_HOURS[pUp.name]}.` : 'Try another time for the next few weeks.', sure: pDown.d!.sure, weight: 38 })
  const dUp = standout(group((p) => slot(p.at).day), 1)
  if (dUp) add({ id: 'day', tone: 'good', title: `${dUp.name} is your best day`, proof: `${x1(dUp.d!.ratio)}× the views of other days, from ${dUp.n} posts.`, action: `Always have something ready for ${dUp.name}.`, sure: dUp.d!.sure, weight: 36 })

  /* 4. How the caption opens */
  const opens = (re: RegExp) => [all.filter((p) => re.test(p.text.split('\n')[0])), all.filter((p) => !re.test(p.text.split('\n')[0]))] as const
  const q = duel(...opens(/\?/))
  if (q && q.ratio > 1) add({ id: 'question', tone: 'good', title: `Opening with a question gets ${x1(q.ratio)}× the views`, proof: `${opens(/\?/)[0].length} posts open with a question.`, action: 'Turn your next headlines into the question a client asks on the phone.', sure: q.sure, weight: 44 })
  const nm = duel(...opens(/\d/))
  if (nm && nm.ratio > 1) add({ id: 'number', tone: 'good', title: `A number in the first line gets ${x1(nm.ratio)}× the views`, proof: `${opens(/\d/)[0].length} posts open with a number.`, action: 'Lead with the figure: the fee, the date, the number of steps.', sure: nm.sure, weight: 42 })

  /* 5. Rhythm */
  const weeks = period / 7
  const per = accts.length ? recent.length / weeks / accts.length : 0
  const rhythm: Tone = per >= 3 ? 'good' : per >= 1.5 ? 'watch' : 'fix'
  const sorted = [now, ...mine.map((p) => p.at).filter((t) => t > now - 90 * DAY)].sort((a, b) => b - a)
  const longest = accts.length === 1 ? Math.floor(Math.max(0, ...sorted.slice(1).map((t, i) => (sorted[i] - t) / DAY))) : 0
  const quiet = accts.filter((a) => !r.posts.some((p) => p.acct === a.id && p.kind !== 'story' && p.at > now - 30 * DAY))
  if (rhythm !== 'good') add({ id: 'rhythm', tone: rhythm, title: 'Post more often', proof: `${per < 0.95 ? per.toFixed(1) : x1(per)} posts a week${accts.length > 1 ? ' for each account' : ''}${longest >= 7 ? `, with a gap of ${longest} days` : ''}.`, action: 'Aim for 3 a week. Make them in one sitting and let the Calendar post them.', sure: 'strong', weight: rhythm === 'fix' ? 78 : 56 })
  else add({ id: 'rhythm', tone: 'good', title: 'You post regularly', proof: `${x1(per)} posts a week${accts.length > 1 ? ' for each account' : ''}.`, action: 'Hold this pace. Better openings will now do more than extra posts.', sure: 'strong', weight: 30 })
  if (quiet.length && accts.length > 1) add({ id: 'quiet', tone: 'watch', title: `${quiet.length} account${quiet.length > 1 ? 's are' : ' is'} asleep`, proof: `No posts in 30 days: ${quiet.map((a) => `@${a.username}`).join(', ')}.`, action: 'Share your best post of the week there, or put the effort into fewer accounts.', sure: 'strong', weight: 54 })

  /* 6. Reach, luck and bonuses */
  const byViews = [...recent].filter((p) => p.views).sort((a, b) => b.views! - a.views!)
  if (byViews.length >= 8) {
    const top = byViews.slice(0, 3).reduce((t, p) => t + p.views!, 0)
    const share = Math.round((top / vv) * 100)
    if (share >= 45) add({ id: 'few', tone: 'watch', title: `3 posts made ${share}% of your views`, proof: `Best: “${byViews[0].text.split('\n')[0].slice(0, 60) || 'your top post'}” with ${byViews[0].views!.toLocaleString('en-CA')}.`, action: 'Make a follow-up to each of the three this week: part 2, the Tamil version, or the most asked question about it.', sure: 'strong', weight: 66 })
  }
  const small = accts.filter((a) => a.followers > 0)
  const beyond = median(reelsAll.map((p) => p.views! / Math.max(1, small.find((a) => a.id === p.acct)?.followers || p.views!)))
  if (reelsAll.length >= 5 && beyond >= 1.5) add({ id: 'beyond', tone: 'good', title: 'Your reels reach new people', proof: `A normal reel gets ${x1(beyond)} views for every follower.`, action: 'Most viewers don’t follow you yet. Say who you help in the bio, and ask them to follow for one clear reason.', sure: 'strong', weight: 57 })
  const fb = recent.filter((p) => p.fb && p.views)
  if (fb.length >= 3) {
    const extra = Math.round((fb.reduce((t, p) => t + p.fb!, 0) / fb.reduce((t, p) => t + p.views!, 0)) * 100)
    if (extra >= 5) add({ id: 'fb', tone: 'good', title: `Sharing to Facebook adds ${extra}% more views`, proof: `${fb.length} posts shared from the Instagram app.`, action: 'Share every post. It takes one tap.', sure: 'strong', weight: 41 })
  }
  const send = median(recent.filter((p) => (p.views || 0) >= 50).map((p) => (((p.shares || 0) + (p.saved || 0)) / p.views!) * 100))
  const star = recent.filter((p) => (p.views || 0) >= 50 && (p.shares || 0) + (p.saved || 0) >= 4).sort((a, b) => ((b.shares || 0) + (b.saved || 0)) / b.views! - ((a.shares || 0) + (a.saved || 0)) / a.views!)[0]
  if (star && ((star.shares || 0) + (star.saved || 0)) / star.views! * 100 > Math.max(1, send * 2)) add({ id: 'sends', tone: 'good', title: 'One post people passed on', proof: `“${star.text.split('\n')[0].slice(0, 60)}”: ${(star.shares || 0) + (star.saved || 0)} shares and saves from ${star.views!.toLocaleString('en-CA')} views.`, action: 'Shares bring new people. Make another one with the same promise.', sure: 'early', weight: 47 })
  const places = accts.flatMap((a) => (a.audience?.who === 'followers' ? a.audience.country : []))
  const people = places.reduce((t, [, n]) => t + n, 0)
  if (people >= 100) {
    const ca = Math.round((places.filter(([c]) => c === 'CA').reduce((t, [, n]) => t + n, 0) / people) * 100)
    if (ca < 65) add({ id: 'abroad', tone: 'watch', title: `${100 - ca}% of followers live outside Canada`, proof: `${ca}% are in Canada, where your clients are.`, action: 'Name the place in the first line and add the location to the post: “Scarborough”, “Brampton”, “GTA”.', sure: 'strong', weight: 49 })
    else add({ id: 'abroad', tone: 'good', title: `${ca}% of followers are in Canada`, proof: 'That’s where your clients are.', action: 'Keep naming local places: Scarborough, Markham, Brampton.', sure: 'strong', weight: 25 })
  }

  const heat = DAYS.map((day) => ({
    day,
    cells: PARTS.map((part) => {
      const c = all.filter((p) => { const s = slot(p.at); return s.day === day && s.part === part })
      return c.length ? { name: `${day} ${part.toLowerCase()}`, n: c.length, times: times(c) } : null
    }),
  }))
  const order: Tone[] = ['fix', 'watch', 'good']
  return {
    scores: [
      { name: 'Leave in the first 3 seconds', value: skip === null ? '–' : `${Math.round(skip)}%`, tone: skipTone, note: watch ? `Average watch time ${watch.toFixed(1)} s` : 'Business reels: about 60 to 66%' },
      { name: 'Reactions per 100 views', value: react === null ? '–' : react.toFixed(1), tone: reactTone, note: 'Good is 3 or more' },
      { name: 'Posts a week', value: per < 0.95 ? per.toFixed(1) : x1(per), tone: rhythm, note: accts.length > 1 ? 'For each account. Aim for 3' : 'Aim for 3' },
    ],
    findings: findings.sort((a, b) => order.indexOf(a.tone) - order.indexOf(b.tone) || b.weight - a.weight),
    formats: chart(group((p) => (p.kind === 'reel' ? 'Reels' : p.kind === 'carousel' ? 'Carousels' : 'Photos'))),
    topics: chart(topics),
    heat,
    parts: PARTS,
    funnel: skip === null || react === null ? null : { leave: Math.round(skip), stay: 100 - Math.round(skip), react },
    sample: all.length,
  }
}
