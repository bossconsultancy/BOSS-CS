import 'server-only'
import { BRAND, CATEGORY_LIST, CategoryId, isCategoryId } from './brand'
import { classifyTopic } from './classify'
import { madeUp, supported } from './facts'
import { careful, parseJson } from './openai'
import { demoPost, PostContent } from './post'
import { TAMIL_STYLE } from './tamil'

// Writes a news post for the code-built designs. Everything it returns is printed on the picture,
// so the reader gets the whole story without opening the caption.

const SYSTEM = `You write Instagram news posts for ${BRAND.name}, a Toronto consultancy. READERS: Sri Lankan, Indian and Tamil Canadian families, newcomers, students and small business owners. They read the PICTURE, not the caption, so the picture must tell them: what happened, who it affects, how much, from when, and what to do.

WRITE FROM THE SOURCE TEXT ONLY. Every figure, date, name and condition must be in it. Leave out what isn't there, never write "unknown" or "check details". Say "proposed" if it isn't final.

EACH SLIDE has:
- kicker: what kind of news, 1 to 3 words ("Study permits", "CRA update").
- headline: 3 to 9 words that say the actual news in sentence case. "Study permits capped at 155,000 for 2027", not "Big changes ahead!". No exclamation marks.
- accent: 1 to 3 words copied exactly from the headline.
- support: one full sentence, 10 to 22 words, adding what the headline can't.
- points: 3 or 4 facts, each "Label: detail" (label 1 to 3 words, whole point 5 to 14 words). "Who: graduate students at public universities", "Fee: $1,205 per adult, up from $1,085". Never a bare label, never a one-word point such as "Apply", no filler ("Stay informed").
- stat: the ONE figure that matters most, as {"value":"$1,205","label":"what it is, 3 to 10 words"}, or null. Never a date or year.
- cta: 2 to 4 words ("Ask us how").
- scene: one sentence describing a real photo for THIS story: the people, the place, what they are doing. A real-life place (kitchen table, campus, clinic, shop, airport), not an office meeting unless the story is about one. No text in it.
- photoSearch: 2 stock photo searches of 2 to 4 plain English words for the same picture. First with the people ("indian family paperwork", "south asian student campus"), second the thing itself ("passport documents", "house keys"). Simple words a photographer would tag. For scams, crime, refusals or illness use objects only, no people.

HOW MANY SLIDES: count the useful facts. 4 or fewer: one slide. More: a carousel of 3 to 5 slides, and use ALL the useful facts:
 1 = the news and the main facts. Middle = one topic each (who qualifies / what it costs / dates / what changed from before / how to apply), with its own headline. Last = what to do now, as steps.
 No fact twice. Never pad to reach a number of slides.

CAPTION: 4 to 7 sentences with the full story in plain words, who it helps and what to do, then how BOSS can help, ending with ${BRAND.phone} and ${BRAND.website}. At most 2 emoji.

RULES: never print when the article was published. Never mention OSAP or student loans. Phone is only ${BRAND.phone}. BOSS is not a law firm, licensed immigration consultant, CPA or financial adviser: never promise approval or results. No long dashes. Plain words; explain a term the first time ("PGWP, the work permit after graduation").

DEPARTMENTS: ${CATEGORY_LIST.map((c) => `"${c.id}" = ${c.name}`).join('; ')}.

Return ONLY JSON: {"category":"<department id>","caption":"","hashtags":["5 to 7, no #, include BOSSConsultancy"],"slides":[{"kicker":"","headline":"","accent":"","support":"","points":[""],"stat":null,"cta":"","scene":"","photoSearch":["",""]}]}`

const str = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s*[—–]\s*/g, (m) => (/\s/.test(m) ? ', ' : '-')) : '')

export interface NewsBrief {
  topic: string
  /** The article and any researched facts: the only source allowed. */
  source: string
  forced: CategoryId | null
  language?: string
  sourceTitle?: string
  sourceDate?: string
}

export async function writeNews(b: NewsBrief): Promise<PostContent[]> {
  const guess = b.forced ?? classifyTopic(b.topic).category
  const ask = [
    `STORY: ${b.topic}`,
    b.forced ? `Department is fixed: "${b.forced}".` : `Likely department: "${guess}". Change it if another fits better.`,
    b.language === 'Tamil' ? `LANGUAGE: TAMIL for every field except category, scene, photoSearch and hashtags. Tamil words are long: keep every line shorter than the limits above.\n${TAMIL_STYLE}` : 'LANGUAGE: English.',
    `SOURCE TEXT:\n${b.source.slice(0, 14000)}`,
  ].join('\n\n')

  let raw = parseJson(await careful(SYSTEM, ask))
  const slidesOf = (r: Record<string, unknown>) => (Array.isArray(r.slides) ? r.slides : []).filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
  const source = `${b.topic}\n${b.source}`
  // A headline can't simply be dropped, so a wrong figure in one gets a second try.
  const wrong = slidesOf(raw).flatMap((s) => madeUp(str(s.headline), source))
  if (!slidesOf(raw).length || wrong.length) {
    const again = parseJson(await careful(SYSTEM, `${ask}\n\nYour last answer ${wrong.length ? `used figures that are NOT in the source (${wrong.join(', ')}). Use only figures from the source.` : 'had no slides.'}`))
    if (slidesOf(again).length) raw = again
  }
  const list = slidesOf(raw).slice(0, 5)
  if (!list.length) throw new Error('The writer returned nothing. Please try again.')

  const category: CategoryId = b.forced ?? (isCategoryId(raw.category) ? raw.category : guess)
  const base = demoPost(category, b.topic, 'informational')
  const pub = (b.sourceDate || '').trim()
  const good = (x: string) => (x && supported(x, source) && !/\bosap\b|student loans?/i.test(x) ? x : '')
  const tags = (Array.isArray(raw.hashtags) ? raw.hashtags : []).map((h) => str(h).replace(/^#/, '').replace(/\s+/g, '')).filter(Boolean)
  if (!tags.some((h) => h.toLowerCase() === 'bossconsultancy')) tags.unshift('BOSSConsultancy')
  const caption = str(raw.caption).split(/(?<=[.!?])\s+/).filter((x) => supported(x, `${source} ${BRAND.phone}`)).join(' ') || base.caption

  const slides = list
    .map((s, i): PostContent => {
      const stat = s.stat && typeof s.stat === 'object' ? (s.stat as Record<string, unknown>) : null
      const value = good(str(stat?.value))
      return {
        category,
        kicker: str(s.kicker),
        headline: good(str(s.headline)) || (i === 0 && !b.language?.startsWith('Tamil') ? b.topic.slice(0, 90) : ''),
        accentWords: [str(s.accent)].filter(Boolean),
        support: good(str(s.support)),
        points: (Array.isArray(s.points) ? s.points : []).map((p) => good(str(p))).filter((p) => p && !(pub && p.includes(pub))).slice(0, 5),
        cta: str(s.cta) || base.cta,
        scene: str(s.scene) || base.scene,
        photoSearch: (Array.isArray(s.photoSearch) ? s.photoSearch : []).map(str).filter(Boolean).slice(0, 2),
        caption,
        hashtags: tags.slice(0, 8),
        news: true,
        keyStat: value && value.length <= 14 && str(stat?.label) ? value : undefined,
        keyStatLabel: value ? str(stat?.label) : undefined,
        language: b.language === 'Tamil' ? 'Tamil' : undefined,
      }
    })
    .filter((s) => s.headline)
  if (!slides.length) throw new Error('Couldn’t write this one from the article. Try again, or paste the story’s text.')
  return slides.map((s, i) => ({ ...s, slide: slides.length > 1 ? { index: i + 1, total: slides.length } : undefined, sourceLine: i === slides.length - 1 && b.sourceTitle ? `Source: ${b.sourceTitle}` : undefined }))
}
