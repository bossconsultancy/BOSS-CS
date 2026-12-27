// Turns the AI's words for a post (PostContent) into a design (DesignSpec) for the code-built templates.
import { CATEGORIES, type CategoryId } from '../brand'
import type { PostContent } from '../post'
import { emptyFields, statOf, type DesignFields, type DesignSpec, type DesignTemplate } from './templates'

/** Where to crop each library photo so a face stays in view. */
export const PHOTO_FOCUS: Record<string, string> = {
  'family-consultation': '42% 40%', 'woman-signing-canada-flag': '36% 40%', 'advisor-man-woman-desk': '20% 35%', 'advisor-young-man-laptop': '42% 40%',
  'team-meeting-whiteboard': '72% 40%', 'advisor-showing-plan': '62% 35%', 'team-of-four-standing': '38% 22%', 'handshake-team-portrait': '50% 40%',
  'legal-consult-law-books': '30% 40%', 'accounting-calculator-team': '26% 40%', 'advisor-tablet-chart': '16% 40%', 'man-laptop-dashboard': '30% 40%',
  'business-meeting-portrait': '45% 40%', 'man-showing-phone-app': '32% 45%', 'travel-planning-family': '52% 40%', 'real-estate-house-plans': '48% 40%',
}

/** Photos that suit each department, best first. */
export const DEPT_PHOTOS: Record<CategoryId, string[]> = {
  immigration: ['family-consultation', 'woman-signing-canada-flag', 'advisor-man-woman-desk', 'handshake-team-portrait', 'travel-planning-family'],
  education: ['advisor-young-man-laptop', 'team-meeting-whiteboard', 'team-of-four-standing', 'man-laptop-dashboard', 'advisor-showing-plan'],
  employment: ['team-of-four-standing', 'handshake-team-portrait', 'advisor-young-man-laptop', 'business-meeting-portrait', 'team-meeting-whiteboard'],
  legal: ['legal-consult-law-books', 'woman-signing-canada-flag', 'advisor-man-woman-desk', 'handshake-team-portrait'],
  accounting: ['accounting-calculator-team', 'advisor-tablet-chart', 'man-laptop-dashboard', 'advisor-man-woman-desk'],
  investment: ['advisor-tablet-chart', 'real-estate-house-plans', 'family-consultation', 'advisor-showing-plan', 'man-laptop-dashboard'],
  business: ['business-meeting-portrait', 'team-meeting-whiteboard', 'handshake-team-portrait', 'man-laptop-dashboard', 'advisor-showing-plan'],
  technology: ['man-showing-phone-app', 'man-laptop-dashboard', 'team-meeting-whiteboard', 'advisor-tablet-chart'],
  travel: ['travel-planning-family', 'family-consultation', 'team-of-four-standing', 'man-showing-phone-app'],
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
      if (/^\s+$/.test(w)) return w
      if (!/[A-Za-z]/.test(w)) {
        if (/\d/.test(w)) first = false
        return w
      }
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

/** Layouts a single post, or the first slide of a carousel, can take. */
const COVERS: DesignTemplate[] = ['full', 'poster', 'band', 'stat', 'panel', 'hero', 'brief']

/** The one used longest ago (never used comes first, then the order given). `used` is newest first. */
function freshest<T extends string>(options: T[], used: string[]): T {
  const age = (o: T) => { const i = used.indexOf(o); return i < 0 ? Infinity : i }
  return options.reduce((best, o) => (age(o) > age(best) ? o : best), options[0])
}

export interface Look { template: DesignTemplate; photo: string; focus: string }

/** A layout and photo that differ from the posts made just before. */
export function pickLook(post: PostContent, recent: { template: string; photo: string }[], opts: { slide?: number; total?: number; again?: boolean } = {}): Look {
  const slide = opts.slide ?? 1
  const total = opts.total ?? 1
  const fields = postFields(post)
  const covers = COVERS.filter((t) => (t !== 'stat' || statOf(fields)) && (t !== 'brief' || fields.chips.length >= 2))
  const used = recent.map((r) => r.template)
  // The arch layout has room for three points; cards need exactly four with labels.
  const n = post.points.filter(Boolean).length
  const fours = n === 4 && post.points.every((p) => /^[^:]{2,30}:\s/.test(p))
  let template: DesignTemplate
  if (total > 2 && slide === total && !n && !opts.again) template = 'cta'
  else if (total > 1 && slide > 1 && !opts.again) template = freshest<DesignTemplate>([...(fours ? ['cards' as const] : []), 'list', 'brief'], used.slice(0, slide - 1))
  else template = freshest<DesignTemplate>([...covers.filter((t) => n <= 3 || (t !== 'hero' && t !== 'full')), ...(n > 3 ? ['list' as const] : []), ...(fours ? ['cards' as const] : [])], used)
  // Layouts without a photo keep one ready in case the layout is changed, but it doesn't count as used.
  const photo = freshest(DEPT_PHOTOS[post.category] || DEPT_PHOTOS.employment, recent.filter((r) => r.template !== 'stat' && r.template !== 'brief').map((r) => r.photo))
  return { template, photo, focus: PHOTO_FOCUS[photo] || '50% 40%' }
}

export function postFields(post: PostContent): DesignFields {
  const head = markAccent(sentenceCase(post.headline), post.accentWords.map((w) => sentenceCase(w).toLowerCase()))
  const points = post.points.filter(Boolean)
  return {
    ...emptyFields(),
    eyebrow: sentenceCase(post.kicker || CATEGORIES[post.category]?.short || ''),
    headline: head,
    sub: post.support || '',
    stat: post.keyStat ? { value: post.keyStat, label: post.keyStatLabel || '' } : null,
    chips: points.slice(0, 5),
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
export function postToDesign(post: PostContent, opts: { slide?: number; total?: number; variation?: number; tamil?: boolean; recent?: { template: string; photo: string }[] } = {}): DesignSpec {
  const cat = post.category
  const look = pickLook(post, opts.recent ?? [], opts)
  const fields = postFields(post)
  return {
    template: look.template,
    color: CATEGORIES[cat]?.primary || '#304656',
    photo: look.photo,
    focus: look.focus,
    cutout: false,
    icons: DEPT_ICONS[cat] || ['check', 'star', 'doc', 'people'],
    en: fields,
    ta: opts.tamil ? fields : undefined,
  }
}
