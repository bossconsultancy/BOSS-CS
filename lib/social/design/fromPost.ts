// Turns the AI's words for a post (PostContent) into a design (DesignSpec) for the code-built templates.
import { CATEGORIES, type CategoryId } from '../brand'
import type { PostContent } from '../post'
import { emptyFields, type DesignFields, type DesignSpec, type DesignTemplate } from './templates'

/** Good photos for each department, in order of preference. */
export const DEPT_PHOTOS: Record<CategoryId, { photo: string; focus: string }[]> = {
  immigration: [{ photo: 'family-consultation', focus: '60% 40%' }, { photo: 'woman-signing-canada-flag', focus: '30% 40%' }, { photo: 'advisor-man-woman-desk', focus: '50% 35%' }],
  education: [{ photo: 'advisor-young-man-laptop', focus: '72% 50%' }, { photo: 'team-meeting-whiteboard', focus: '60% 40%' }, { photo: 'advisor-showing-plan', focus: '55% 40%' }],
  employment: [{ photo: 'advisor-young-man-laptop', focus: '72% 50%' }, { photo: 'team-of-four-standing', focus: '50% 22%' }, { photo: 'handshake-team-portrait', focus: '50% 40%' }],
  legal: [{ photo: 'legal-consult-law-books', focus: '40% 40%' }, { photo: 'woman-signing-canada-flag', focus: '30% 40%' }, { photo: 'advisor-man-woman-desk', focus: '50% 35%' }],
  accounting: [{ photo: 'accounting-calculator-team', focus: '50% 40%' }, { photo: 'advisor-tablet-chart', focus: '40% 40%' }, { photo: 'man-laptop-dashboard', focus: '40% 40%' }],
  investment: [{ photo: 'advisor-tablet-chart', focus: '40% 40%' }, { photo: 'family-consultation', focus: '60% 40%' }, { photo: 'advisor-showing-plan', focus: '55% 40%' }],
  business: [{ photo: 'team-meeting-whiteboard', focus: '60% 40%' }, { photo: 'business-meeting-portrait', focus: '50% 40%' }, { photo: 'advisor-showing-plan', focus: '55% 40%' }],
  technology: [{ photo: 'man-showing-phone-app', focus: '35% 45%' }, { photo: 'man-laptop-dashboard', focus: '40% 40%' }, { photo: 'team-meeting-whiteboard', focus: '60% 40%' }],
  travel: [{ photo: 'travel-planning-family', focus: '45% 45%' }, { photo: 'family-consultation', focus: '60% 40%' }, { photo: 'team-of-four-standing', focus: '50% 22%' }],
}

const DEPT_ICONS: Record<CategoryId, string[]> = {
  immigration: ['doc', 'check', 'shield', 'pin'],
  education: ['cap', 'doc', 'star', 'calendar'],
  employment: ['case', 'doc', 'star', 'people'],
  legal: ['scale', 'doc', 'shield', 'check'],
  accounting: ['calc', 'doc', 'money', 'calendar'],
  investment: ['chart', 'shield', 'money', 'star'],
  business: ['case', 'chart', 'star', 'people'],
  technology: ['chat', 'shield', 'chart', 'check'],
  travel: ['plane', 'calendar', 'pin', 'star'],
}

// Short words that stay in capitals when an ALL CAPS headline is turned into sentence case.
const KEEP_CAPS = new Set(['BOSS', 'CS', 'PR', 'CRA', 'IRCC', 'GST', 'HST', 'GST/HST', 'TFSA', 'RRSP', 'RESP', 'PSW', 'ECE', 'ECEA', 'IELTS', 'CELPIP', 'POS', 'CRM', 'ERP', 'AI', 'IT', 'T4', 'T1', 'T2', 'OHIP', 'SIN', 'LMIA', 'PGWP', 'CPA', 'POA', 'US', 'USA', 'UK', 'EI', 'CPP', 'OAS', 'GIS', 'CCB', 'G2', 'G3', 'AZ', 'DZ'])
const PROPER = ['Canada', 'Canadian', 'Canadians', 'Ontario', 'Toronto', 'Scarborough', 'Markham', 'Mississauga', 'Brampton', 'Pickering', 'Tamil', 'English', 'French', 'Diwali', 'Pongal', 'Christmas', 'Thai', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'Express', 'Entry', 'Sri', 'Lanka', 'India']
const PROPER_MAP = new Map(PROPER.map((w) => [w.toLowerCase(), w]))

/** "FREE RESUME\nREVIEW FOR NEWCOMERS" → "Free resume review for newcomers" (keeps CRA, PR, Canada…). */
export function sentenceCase(s: string): string {
  const letters = s.replace(/[^A-Za-z]/g, '')
  if (!letters || letters !== letters.toUpperCase()) return s.replace(/\n/g, ' ')
  let first = true
  return s
    .replace(/\n/g, ' ')
    .split(/(\s+)/)
    .map((w) => {
      if (/^\s+$/.test(w) || !/[A-Za-z]/.test(w)) return w
      const core = w.replace(/[^A-Za-z0-9/]/g, '')
      let out: string
      if (KEEP_CAPS.has(core)) out = w
      else {
        const low = w.toLowerCase()
        const key = low.replace(/[^a-z]/g, '')
        out = PROPER_MAP.has(key) ? low.replace(key, PROPER_MAP.get(key)!) : low
        if (first) out = out.replace(/[a-z]/, (c) => c.toUpperCase())
      }
      first = false
      return out
    })
    .join('')
}

/** Puts [ ] around the first accent word(s) so they show in italic in the department colour. */
function markAccent(headline: string, accent: string[]): string {
  for (const a of accent) {
    if (!a) continue
    const re = new RegExp(`(^|[^\\p{L}])(${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?=$|[^\\p{L}])`, 'iu')
    const m = re.exec(headline)
    if (m) return headline.slice(0, m.index + m[1].length) + `[${headline.slice(m.index + m[1].length, m.index + m[1].length + m[2].length)}]` + headline.slice(m.index + m[0].length)
  }
  return headline
}

function pickTemplate(post: PostContent, slide: number, total: number): DesignTemplate {
  if (total > 1) {
    if (slide === 1) return 'hero'
    if (slide === total && total > 2) return 'cta'
    return post.points.length >= 4 ? 'cards' : 'list'
  }
  if (post.news && post.points.length >= 4) return 'cards'
  return 'hero'
}

export function postFields(post: PostContent): DesignFields {
  const head = markAccent(sentenceCase(post.headline), post.accentWords.map((w) => sentenceCase(w).toLowerCase()))
  const points = post.points.filter(Boolean)
  const statLine = post.keyStat ? `${post.keyStat}${post.keyStatLabel ? `: ${post.keyStatLabel}` : ''}` : ''
  const sub = [statLine, post.support].filter(Boolean).join('. ')
  return {
    ...emptyFields(),
    eyebrow: sentenceCase(post.kicker || CATEGORIES[post.category]?.short || ''),
    headline: head,
    sub,
    chips: points.slice(0, 3),
    items: points.slice(0, 5),
    cards: points.slice(0, 4).map((p) => {
      const [title, ...rest] = p.split(/:\s*/)
      return { title: title.trim(), text: rest.join(': ').trim() }
    }),
    note: post.takeaway ? { title: 'What this means for you', text: post.takeaway } : null,
    cta: post.cta || '',
    caption: post.caption || '',
  }
}

/** A full design for one post (or one slide of a carousel). */
export function postToDesign(post: PostContent, opts: { slide?: number; total?: number; variation?: number; tamil?: boolean } = {}): DesignSpec {
  const slide = opts.slide ?? 1
  const total = opts.total ?? 1
  const cat = post.category
  const photos = DEPT_PHOTOS[cat] || DEPT_PHOTOS.employment
  const pick = photos[((opts.variation ?? 0) + slide - 1) % photos.length]
  const fields = postFields(post)
  return {
    template: pickTemplate(post, slide, total),
    color: CATEGORIES[cat]?.primary || '#304656',
    photo: pick.photo,
    focus: pick.focus,
    cutout: false,
    icons: DEPT_ICONS[cat] || ['check', 'star', 'doc', 'people'],
    en: fields,
    ta: opts.tamil ? fields : undefined,
  }
}
