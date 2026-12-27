// BOSS CS post designs, built in code (no AI images). The same system as the boss-social-posts skill:
// glassy light / navy / department-colour backgrounds, Poppins with Lora Italic accent words, real photos,
// glass chips and cards, a CTA pill and the phone and website. Tamil is drawn in the Bamini fonts.
// Portrait is designed at 1080 x 1350; story reuses it with safe zones; square and landscape have split layouts.
import { toBamini } from './bamini'

export type DesignTemplate = 'hero' | 'full' | 'band' | 'panel' | 'poster' | 'stat' | 'brief' | 'list' | 'cards' | 'cta'
export type DesignFormat = 'ig_post' | 'square' | 'story' | 'fb_landscape'
export type DesignLang = 'en' | 'ta'

export interface DesignFields {
  eyebrow: string
  /** {word} = solid pill, [words] = italic accent in the department colour. */
  headline: string
  sub: string
  chips: string[]
  items: string[]
  cards: { title: string; text: string }[]
  note: { title: string; text: string } | null
  cta: string
  caption: string
  /** Big number layout: the number and what it means. Taken from the points when empty. */
  stat?: { value: string; label: string } | null
}

export interface DesignSpec {
  template: DesignTemplate
  /** Department colour. */
  color: string
  /** Library photo name (in /social-design/photos), a URL, or a data URL; '' for none. */
  photo: string
  /** CSS object-position for the crop. */
  focus: string
  /** Faces in the photo as [x, y, width, height] in percent: the crop keeps them whole. [] = crop by `focus` only. */
  faces?: number[][]
  /** Who took a stock photo. */
  credit?: { name: string; url: string; site?: string }
  /** Stock photo id, so the next post gets another one. */
  stockId?: string
  /** Transparent PNG of a person: drawn without a frame. */
  cutout: boolean
  icons: string[]
  en: DesignFields
  ta?: DesignFields
}

export const FORMAT_SIZE: Record<DesignFormat, { w: number; h: number; label: string }> = {
  ig_post: { w: 1080, h: 1350, label: 'Instagram feed 4:5' },
  square: { w: 1080, h: 1080, label: 'Square 1:1' },
  story: { w: 1080, h: 1920, label: 'Story / Reel 9:16' },
  fb_landscape: { w: 1200, h: 630, label: 'Facebook landscape' },
}

export const TEMPLATES: { id: DesignTemplate; name: string; use: string }[] = [
  { id: 'hero', name: 'Hero', use: 'The main offer, photo in an arch, 3 chips' },
  { id: 'full', name: 'Full photo', use: 'Photo fills the post, words over it' },
  { id: 'band', name: 'Photo on top', use: 'Wide photo above, words below' },
  { id: 'panel', name: 'Side panel', use: 'Navy panel beside a tall photo' },
  { id: 'poster', name: 'Poster', use: 'Department colour, huge headline, black and white photo' },
  { id: 'stat', name: 'Big number', use: 'One large number, no photo (needs a number in the words)' },
  { id: 'brief', name: 'Bulletin', use: 'Big words and numbered points, no photo' },
  { id: 'list', name: 'List', use: 'Dark navy, numbered points, round photo' },
  { id: 'cards', name: 'Cards', use: '4 glass cards with icons' },
  { id: 'cta', name: 'Call to action', use: 'Department colour, wide photo, contact' },
]

export const PHOTO_LIBRARY: { id: string; label: string }[] = [
  { id: 'advisor-young-man-laptop', label: 'Advisor with a young man' },
  { id: 'advisor-man-woman-desk', label: 'Advisor and client at a desk' },
  { id: 'advisor-showing-plan', label: 'Advisor showing a plan' },
  { id: 'advisor-tablet-chart', label: 'Advisor with a tablet chart' },
  { id: 'woman-signing-canada-flag', label: 'Woman signing, Canada flag' },
  { id: 'man-laptop-dashboard', label: 'Man with a laptop dashboard' },
  { id: 'man-showing-phone-app', label: 'Man showing a phone app' },
  { id: 'team-of-four-standing', label: 'Team of four standing' },
  { id: 'team-meeting-whiteboard', label: 'Team at a whiteboard' },
  { id: 'handshake-team-portrait', label: 'Handshake (tall)' },
  { id: 'business-meeting-portrait', label: 'Business meeting (tall)' },
  { id: 'family-consultation', label: 'Family consultation' },
  { id: 'travel-planning-family', label: 'Family planning travel' },
  { id: 'legal-consult-law-books', label: 'Legal consult, law books' },
  { id: 'accounting-calculator-team', label: 'Accounting with a calculator' },
  { id: 'real-estate-house-plans', label: 'House plans' },
]

/** Faces in the library photos (percent). */
export const LIBRARY_FACES: Record<string, number[][]> = {
  'accounting-calculator-team': [[23, 20, 14, 21], [50, 22, 13, 20], [71, 25, 11, 17]],
  'advisor-man-woman-desk': [[18, 14, 16, 23], [72, 18, 14, 21]],
  'advisor-showing-plan': [[11, 11, 13, 20], [25, 22, 10, 15], [52, 21, 10, 14]],
  'advisor-tablet-chart': [[21, 27, 12, 17], [55, 24, 15, 22], [74, 30, 13, 20]],
  'advisor-young-man-laptop': [[39, 23, 13, 19], [68, 20, 14, 21]],
  'business-meeting-portrait': [[12, 28, 14, 14], [28, 32, 13, 10], [54, 33, 14, 11], [78, 31, 12, 9]],
  'family-consultation': [[13, 18, 12, 16], [32, 36, 9, 12], [40, 23, 10, 16], [74, 18, 15, 22]],
  'handshake-team-portrait': [[13, 22, 14, 13], [28, 30, 13, 11], [44, 26, 14, 11], [68, 24, 14, 11], [81, 34, 12, 11]],
  'legal-consult-law-books': [[34, 20, 12, 19], [64, 22, 16, 24]],
  'man-laptop-dashboard': [[30, 19, 16, 23], [68, 24, 13, 19]],
  'man-showing-phone-app': [[28, 17, 17, 26], [69, 20, 13, 20]],
  'real-estate-house-plans': [[24, 21, 14, 21], [40, 27, 12, 18], [66, 21, 14, 21]],
  'team-meeting-whiteboard': [[12, 27, 12, 20], [25, 18, 14, 22], [61, 19, 12, 18]],
  'team-of-four-standing': [[14, 8, 11, 17], [34, 18, 10, 15], [58, 10, 11, 17], [78, 21, 9, 14]],
  'travel-planning-family': [[20, 20, 10, 15], [32, 21, 10, 14], [52, 22, 9, 13], [79, 20, 9, 13]],
  'woman-signing-canada-flag': [[35, 22, 12, 18], [66, 27, 14, 20]],
}

export const ICON_NAMES = ['check', 'doc', 'star', 'search', 'leaf', 'chat', 'people', 'calendar', 'clock', 'cap', 'case', 'home', 'plane', 'scale', 'calc', 'chart', 'shield', 'money', 'pin', 'phone', 'globe'] as const

export const ASSET_BASE = '/social-design/'

const CONTACT = { phone: '416 605 0101', website: 'www.bosscs.com' }
const C = { navy: '#304656', ink: '#1D2C37', body: '#4A5C69', muted: '#5A6C78', bg: '#F3F6F8' }

export function emptyFields(): DesignFields {
  return { eyebrow: '', headline: '', sub: '', chips: [], items: [], cards: [], note: null, cta: '', caption: '' }
}

export function photoUrl(photo: string): string {
  if (!photo) return ''
  if (/^(data:|https?:|\/)/.test(photo)) return photo
  return `${ASSET_BASE}photos/${photo}.jpg`
}

/* ---------------- icons ---------------- */
const P = (d: string, w = 2.1) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
const ICONS: Record<string, string> = {
  check: P('M5 12.5l4.2 4.2L19 7', 2.6),
  arrow: P('M5 12h13M13 6l6 6-6 6', 2.6),
  doc: P('M7 3h7l5 5v13H7z M14 3v5h5 M10 12h6 M10 16h6'),
  star: P('M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z'),
  search: `<circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="2.2"/>` + P('M15 15l5 5', 2.4),
  leaf: P('M12 3l1.6 3.4 3-1-1 3.3L19 10l-2.6 1.5 1 3.4-3.3-.8L12 17l-2.1-2.9-3.3.8 1-3.4L5 10l3.4-1.3-1-3.3 3 1z M12 17v4', 1.9),
  chat: P('M4 5h16v11H9l-5 4z', 2.2),
  phone: P('M6.6 3.5l3 .6 1.2 3.7-2 1.6a12 12 0 006 6l1.6-2 3.7 1.2.6 3a2 2 0 01-2 2.2A16.5 16.5 0 014.4 5.5a2 2 0 012.2-2z', 2),
  globe: `<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/>` + P('M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17', 2),
  people: `<circle cx="9" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/>` + P('M3.5 19c.6-3.4 2.8-5.2 5.5-5.2s4.9 1.8 5.5 5.2M16 5.3a3 3 0 010 5.6M17.5 14c1.7.5 2.8 2 3.1 5', 2),
  calendar: P('M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5'),
  clock: `<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/>` + P('M12 7v5l3.5 2'),
  cap: P('M2.5 9L12 4.5 21.5 9 12 13.5z M6.5 11v4.5c3 2.3 8 2.3 11 0V11 M21.5 9v5'),
  case: P('M3.5 8h17v11h-17z M9 8V5.5h6V8 M3.5 13h17'),
  home: P('M4 11l8-6.5 8 6.5 M6 9.5V20h12V9.5 M10 20v-5h4v5'),
  plane: P('M3 13.5l18-7-5.5 15-3.5-6.5z M12 15l3-4'),
  scale: P('M12 4v16 M7 20h10 M5 7h14 M5 7l-2.5 6h5z M19 7l-2.5 6h5z'),
  calc: P('M6 3h12v18H6z M9 7h6 M9 11h.01 M12 11h.01 M15 11h.01 M9 14.5h.01 M12 14.5h.01 M15 14.5h.01 M9 18h.01 M12 18h3', 2.2),
  chart: P('M4 20h16 M7 16v-4 M11 16V8 M15 16v-6 M19 16V5'),
  shield: P('M12 3l7.5 3v6c0 4.5-3.2 7.6-7.5 9-4.3-1.4-7.5-4.5-7.5-9V6z M8.8 12l2.2 2.2 4.2-4.4'),
  money: P('M3 7h18v10H3z M12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z M6 10v4 M18 10v4'),
  pin: P('M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0c0 5.4-6.5 11-6.5 11z M12 7.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z'),
}
const icon = (n: string, s = 34, color = 'currentColor') =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" style="color:${color};flex:none">${ICONS[n] || ICONS.check}</svg>`

/* ---------------- text ---------------- */
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function tx(s: unknown, bold = true) {
  return toBamini(String(s ?? ''))
    .map((r) => (r.bam ? `<span class="${bold ? 'tb' : 'tr'}">${esc(r.t)}</span>` : esc(r.t)))
    .join('')
}
/** A fact: "Fee: $1,205 per adult" gets a bold label. */
function fact(s: string) {
  const m = /^([^:]{2,30}):\s+(\S[\s\S]*)$/.exec(String(s ?? ''))
  return m ? `<b class="lb">${tx(m[1], true)}</b> ${tx(m[2], false)}` : tx(s, false)
}
function hl(s: string) {
  return String(s ?? '')
    .split(/(\{[^}]*\}|\[[^\]]*\])/)
    .filter(Boolean)
    .map((p) => (p.startsWith('{') ? `<span class="pill">${tx(p.slice(1, -1))}</span>` : p.startsWith('[') ? `<span class="hl">${tx(p.slice(1, -1))}</span>` : tx(p)))
    .join('')
    .replace(/\n/g, '<br>')
}

/* ---------------- shapes ---------------- */
const glow = (x: number, y: number, size: number, color: string, op = 0.55, blur = 90) =>
  `<div class="deco" style="left:${x}px;top:${y}px;width:${size}px;height:${size}px;border-radius:50%;background:${color};opacity:${op};filter:blur(${blur}px)"></div>`
const ringLine = (x: number, y: number, size: number, color: string, w = 2) =>
  `<div class="deco" style="left:${x}px;top:${y}px;width:${size}px;height:${size}px;border-radius:50%;border:${w}px solid ${color}"></div>`
const spark = (x: number, y: number, size: number, color: string) =>
  `<svg class="deco" style="left:${x}px;top:${y}px;width:${size}px;height:${size}px" viewBox="0 0 100 100"><path d="M50 0C53 35 65 47 100 50 65 53 53 65 50 100 47 65 35 53 0 50 35 47 47 35 50 0z" fill="${color}"/></svg>`

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16)
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)))
  return '#' + [f(r), f(g), f(b)].map((v) => v.toString(16).padStart(2, '0')).join('')
}

function lum(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}
function contrast(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}
/** First colour with enough contrast on the background, otherwise the one with the most. */
function readable(bg: string, options: string[], min = 3) {
  return options.find((c) => contrast(c, bg) >= min) ?? options.slice().sort((m, n) => contrast(n, bg) - contrast(m, bg))[0]
}

/** Every text colour is chosen by contrast against what is behind it. */
export function palette(A: string) {
  const LIGHT_BG = '#EEF2F5', DARK_BG = '#2A3E4C'
  const onAccent = contrast('#FFFFFF', A) >= 2.6 ? '#FFFFFF' : C.ink // headline / pill text on the accent colour
  return {
    onAccent,
    accentOnLight: readable(LIGHT_BG, [A, shade(A, -0.25), shade(A, -0.45), shade(A, -0.6)], 3), // italic words on light
    accentOnDark: readable(DARK_BG, [shade(A, 0.45), shade(A, 0.6), shade(A, 0.75), '#FFFFFF'], 4), // italic words on navy
    // italic words on the accent background: a colour clearly different from the headline
    accentOnAccent: onAccent === '#FFFFFF' ? readable(A, [C.ink, shade(A, 0.8), '#FFFFFF'], 3) : readable(A, [shade(A, -0.6), '#FFFFFF'], 3),
    lightLogo: onAccent === '#FFFFFF',
  }
}

const lightBg = (A: string) =>
  `<div class="deco" style="inset:0;background:linear-gradient(160deg,#F7F9FB 0%,#EDF2F5 55%,#E6EDF1 100%)"></div>` +
  glow(640, 760, 620, A, 0.32, 110) + glow(-160, -120, 520, '#9FC3DA', 0.35, 110) + glow(760, -80, 360, '#ffffff', 0.9, 60)
const darkBg = (A: string) =>
  `<div class="deco" style="inset:0;background:linear-gradient(155deg,#2B4050 0%,${C.navy} 45%,#1E2E39 100%)"></div>` +
  glow(560, 40, 620, A, 0.42, 120) + glow(-220, 900, 560, '#5D8AA8', 0.35, 120)
const accentBg = (A: string) =>
  `<div class="deco" style="inset:0;background:linear-gradient(150deg,${A} 0%,${A} 45%,${shade(A, -0.22)} 100%)"></div>` +
  glow(560, -160, 600, '#ffffff', 0.35, 110) + glow(-200, 900, 600, shade(A, -0.45), 0.45, 120)

/* ---------------- pieces ---------------- */
interface Ctx { A: string; lang: DesignLang; noBg: boolean; photo: string }
const eyebrow = (text: string, x: number, y: number, cls = '') => (text ? `<div class="eyebrow ${cls}" style="left:${x}px;top:${y}px"><i></i>${tx(text)}</div>` : '')
const chip = (text: string, ic = 'check', cls = '') => `<div class="chip ${cls}"><span class="ic">${icon(ic, 26)}</span><span>${fact(text)}</span></div>`
/** Tells the page which faces to keep whole. `inset` is the part of the frame lost to round corners. */
const keep = (s: DesignSpec, inset = 0) => {
  const f = s.faces ?? LIBRARY_FACES[s.photo] ?? []
  return f.length ? ` data-faces="${esc(JSON.stringify(f))}" data-inset="${inset}"` : ''
}
/** The phone number, big: what every post is for. */
const call = (A: string, size: number, color: string, style = '', web = true) => {
  const K = palette(A)
  return `<div class="call" style="color:${color};${style}"><span class="ring" style="width:${Math.round(size * 1.18)}px;height:${Math.round(size * 1.18)}px;background:${A};color:${K.onAccent}">${icon('phone', Math.round(size * 0.66))}</span><span><b style="font-size:${size}px">${CONTACT.phone}</b>${web ? `<i style="font-size:${Math.max(20, Math.round(size * 0.32))}px">${CONTACT.website}</i>` : ''}</span></div>`
}
const photo = (s: DesignSpec, src: string, x: number, y: number, w: number, h: number, radius: string, extra = '') =>
  src ? `<div class="photo" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${radius};${extra}"><img src="${esc(src)}"${keep(s, radius === '50%' ? 0.12 : radius.startsWith('2') ? 0.05 : 0)} style="object-position:${esc(s.focus || '50% 40%')}"></div>` : ''
const cutout = (src: string, x: number, y: number, w: number, h: number) =>
  src ? `<img class="deco" src="${esc(src)}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;object-fit:contain;object-position:bottom center;filter:drop-shadow(0 24px 40px rgba(15,30,42,.28))">` : ''

/** The number for the big number layout: money, a percentage or a count like 403,000. Never a date or a phone number. */
export function statOf(t: DesignFields): { value: string; label: string } | null {
  if (t.stat?.value) return t.stat
  for (const c of [...t.chips, ...t.items]) {
    const m = /[$€£]\s?\d[\d,.]*\d?(?:\s?(?:million|billion|[KMB]\b))?|\d+(?:\.\d+)?\s?%|\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?\s?(?:million|billion)/i.exec(c)
    if (m) return { value: m[0].replace(/[.,]$/, '').trim(), label: c }
  }
  return null
}

function css(A: string, W: number, H: number) {
  const B = ASSET_BASE
  const K = palette(A)
  return `
@font-face { font-family: P; src: url(${B}fonts/Poppins-Light.ttf); font-weight: 300; }
@font-face { font-family: P; src: url(${B}fonts/Poppins-Regular.ttf); font-weight: 400; }
@font-face { font-family: P; src: url(${B}fonts/Poppins-Medium.ttf); font-weight: 500; }
@font-face { font-family: P; src: url(${B}fonts/Poppins-Bold.ttf); font-weight: 700; }
@font-face { font-family: L; src: url(${B}fonts/Lora-Italic-Variable.ttf); font-style: italic; font-weight: 400 700; }
@font-face { font-family: BB; src: url(${B}fonts/BAMINI-Tamil07.ttf); }
@font-face { font-family: BR; src: url(${B}fonts/BAMINI-Tamil12.ttf); }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
body { font-family: P, sans-serif; color: ${C.ink}; background: ${C.bg}; position: relative; -webkit-font-smoothing: antialiased; }
.tb { font-family: BB; font-weight: 400; font-style: normal; font-size: 1.1em; letter-spacing: 0; }
.tr { font-family: BR; font-weight: 400; font-style: normal; font-size: 1.12em; letter-spacing: 0; }
.stage { position: absolute; left: 0; width: 1080px; height: 1350px; }
.deco { position: absolute; pointer-events: none; }
.logo { position: absolute; left: 76px; top: 70px; height: 58px; }
.glass { background: rgba(255,255,255,.55); border: 1.5px solid rgba(255,255,255,.85);
  backdrop-filter: blur(22px) saturate(1.5); -webkit-backdrop-filter: blur(22px) saturate(1.5);
  box-shadow: 0 20px 50px rgba(25,45,60,.12), inset 0 1px 0 rgba(255,255,255,.9); }
.glass.dark { background: rgba(255,255,255,.09); border-color: rgba(255,255,255,.22); box-shadow: 0 20px 50px rgba(0,0,0,.18), inset 0 1px 0 rgba(255,255,255,.18); color: #fff; }
.eyebrow { position: absolute; display: inline-flex; align-items: center; gap: 12px; font: 500 19px P; letter-spacing: .22em;
  text-transform: uppercase; padding: 13px 24px 13px 18px; border-radius: 99px; color: ${C.navy}; white-space: nowrap; }
.eyebrow.dark { color: #fff; }
.eyebrow .tb { letter-spacing: 0; font-size: 1.3em; }
.eyebrow i { width: 9px; height: 9px; border-radius: 50%; background: ${A}; display: block; box-shadow: 0 0 0 5px ${A}33; }
h1 { position: absolute; overflow-wrap: normal; font: 500 92px/1.04 P; letter-spacing: -0.035em; color: ${C.ink}; }
h1 .tb { line-height: 1.15; letter-spacing: 0; }
.hl { font-family: L, serif; font-style: italic; font-weight: 500; letter-spacing: -0.01em; color: ${K.accentOnLight}; }
.hl .tb { font-style: normal; }
.pill { background: ${A}; color: ${K.onAccent}; border-radius: 999px; padding: 0 .28em .06em; display: inline-block; line-height: 1.06; font-weight: 600; }
.sub { position: absolute; font: 300 30px/1.5 P; color: ${C.body}; }
.chips { position: absolute; display: flex; flex-direction: column; gap: 16px; }
.chip { display: flex; align-items: center; gap: 16px; border-radius: 999px; padding: 11px 30px 11px 11px;
  font: 500 26px/1.25 P; color: ${C.ink}; width: max-content; max-width: 100%; }
.chip.dark { color: #fff; }
.chip .ic { width: 48px; height: 48px; border-radius: 50%; background: ${A}; color: ${K.onAccent}; display: grid; place-items: center; flex: none; box-shadow: 0 6px 16px ${A}55; }
.call { position: absolute; display: inline-flex; align-items: center; gap: 20px; white-space: nowrap; }
.call .ring { border-radius: 50%; display: grid; place-items: center; flex: none; }
.call b { display: block; font-family: P; font-weight: 700; line-height: 1; letter-spacing: -0.03em; }
.call i { display: block; font-family: P; font-style: normal; font-weight: 400; line-height: 1.2; margin-top: 8px; opacity: .78; }
.box .call { position: static; align-self: flex-start; }
.photo { position: absolute; overflow: hidden; background: #cfd8de; box-shadow: 0 30px 60px rgba(20,35,48,.22); }
.photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
.note { position: absolute; border-radius: 28px; padding: 24px 28px; font: 300 23px/1.45 P; color: #3D4F5C; }
.note b { display: block; font: 500 26px P; color: ${C.ink}; margin-bottom: 4px; letter-spacing: -0.01em; }
.cards { position: absolute; display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.card { border-radius: 30px; padding: 26px 28px 28px; }
.card .ci { width: 60px; height: 60px; border-radius: 18px; display: grid; place-items: center; margin-bottom: 18px; color: ${K.onAccent}; background: ${A}; box-shadow: 0 8px 18px ${A}44; }
.card b { display: block; font: 500 30px/1.2 P; letter-spacing: -0.015em; color: ${C.ink}; margin-bottom: 6px; }
.card span.d { font: 400 26px/1.4 P; color: ${C.muted}; }
.num { font-family: L, serif; font-style: italic; font-weight: 500; }
/* the newer layouts: a column that shrinks as a whole until everything fits */
.box { position: absolute; display: flex; flex-direction: column; padding-bottom: 16px; }
.box > * { flex: none; }
.box h1, .box .eyebrow { position: static; }
.box .eyebrow { align-self: flex-start; padding: 0; font-size: 23px; letter-spacing: .16em; }
.box .eyebrow .tb { font-size: 1.45em; }
.box h1 .hl { line-height: .8; }
.grow { flex: 1 1 0 !important; min-height: 0; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 24px; flex-wrap: wrap; }
.pts { display: flex; flex-direction: column; }
.pt { display: flex; align-items: flex-start; gap: 18px; font: 400 29px/1.32 P; padding: 17px 0; border-top: 1.5px solid rgba(29,44,55,.16); }
.pt svg { margin-top: 3px; }
.lb { font-weight: 700; }
.lb::after { content: ':'; }
.box .lead { font: 400 29px/1.42 P; color: ${C.body}; }
.box.on-dark .lead { color: rgba(255,255,255,.88); }
.on-dark { color: #fff; }
.on-dark .pt { border-color: rgba(255,255,255,.26); }
`
}

/* ---------------- portrait templates (1080 x 1350) ---------------- */
type Tpl = (s: DesignSpec, t: DesignFields, x: Ctx) => string
const T: Record<Exclude<DesignTemplate, WideTemplate>, Tpl> = {
  hero: (s, t, x) => {
    const { A } = x
    const pic = s.cutout
      ? ringLine(470, 430, 680, `${A}55`, 2) + cutout(x.photo, 420, 360, 700, 990)
      : x.photo ? ringLine(500, 420, 640, `${A}66`, 2) + photo(s, x.photo, 556, 486, 452, 680, '226px 226px 40px 40px') : ''
    return `${x.noBg ? '' : lightBg(A)}${pic}${spark(940, 450, 54, A)}
${eyebrow(t.eyebrow, 76, 178, 'glass')}
<h1 data-fit="${x.photo && !s.cutout ? 215 : 420}" style="left:76px;top:252px;width:${s.cutout ? 640 : 900}px">${hl(t.headline)}</h1>
${t.sub ? `<p class="sub" data-fit="200" data-below="h1" style="left:76px;top:560px;width:${x.photo ? 420 : 900}px">${tx(t.sub, false)}</p>` : ''}
<div class="chips" data-below=".sub,h1" style="left:76px;top:800px;width:${x.photo && !s.cutout ? 460 : 620}px">${t.chips.slice(0, 3).map((c, i) => chip(c, s.icons[i] || 'check', 'glass')).join('')}</div>
${call(A, 92, C.ink, 'left:76px;top:1186px')}`
  },
  list: (s, t, x) => {
    const { A } = x
    return `${x.noBg ? '' : darkBg(A)}
${s.cutout
      ? ringLine(600, 90, 520, 'rgba(255,255,255,.25)', 2) + cutout(x.photo, 560, 60, 560, 640)
      : x.photo ? ringLine(576, 92, 492, 'rgba(255,255,255,.22)', 2) + ringLine(604, 120, 436, A, 3) + photo(s, x.photo, 622, 138, 400, 400, '50%') : ''}
${spark(596, 510, 46, '#fff')}${spark(980, 110, 26, A)}
${eyebrow(t.eyebrow, 76, 178, 'glass dark')}
<h1 data-fit="${t.sub ? 230 : 360}" style="left:76px;top:252px;width:${x.photo ? 510 : 900}px;color:#fff;font-size:${t.sub ? 84 : 100}px">${hl(t.headline).replace(/class="hl"/g, `class="hl" style="color:${palette(A).accentOnDark}"`)}</h1>
${t.sub ? `<p class="sub" data-fit="${x.photo ? 170 : 110}" data-below="h1" style="left:76px;top:470px;width:${x.photo ? 500 : 928}px;color:rgba(255,255,255,.86);font-size:27px">${tx(t.sub, false)}</p>` : ''}
<div class="chips" data-below=".sub" style="left:76px;top:650px;width:928px;gap:${t.items.length > 4 ? 10 : 16}px">${t.items.slice(0, 5).map((it, i) =>
      `<div class="chip glass dark" style="width:100%;border-radius:26px;padding:${t.items.length > 4 ? '9px 26px 9px 14px' : '16px 26px 16px 16px'};font-size:${t.items.length > 4 ? 26 : 28}px"><span class="ic" style="background:transparent;box-shadow:none;border:2px solid ${A}"><span class="num" style="font-size:26px;color:#fff">0${i + 1}</span></span><span>${fact(it)}</span></div>`).join('')}</div>
${call(A, 100, '#fff', 'left:76px;top:1166px')}`
  },
  cards: (s, t, x) => {
    const { A } = x
    const cards = t.cards.slice(0, 4).map((k, i) =>
      `<div class="card glass"><div class="ci">${icon(s.icons[i] || 'check', 32)}</div><b>${tx(k.title)}</b><span class="d">${tx(k.text, false)}</span></div>`).join('')
    return `${x.noBg ? '' : lightBg(A)}${glow(-100, 520, 520, A, 0.25, 110)}${spark(930, 120, 60, A)}${spark(870, 230, 26, C.navy)}
${eyebrow(t.eyebrow, 76, 178, 'glass')}
<h1 data-fit="220" style="left:76px;top:262px;width:900px;font-size:86px">${hl(t.headline)}</h1>
<div class="cards" style="left:76px;top:500px;width:928px">${cards}</div>
<div data-below=".cards" style="position:absolute;left:76px;top:960px;bottom:192px;width:928px;display:flex;gap:20px">
${x.photo ? `<div style="flex:1.05;border-radius:32px;overflow:hidden;min-height:0"><img src="${esc(x.photo)}"${keep(s)} style="width:100%;height:100%;object-fit:cover;object-position:${esc(s.focus || '50% 40%')};display:block"></div>` : ''}
${t.note || t.sub ? `<div class="note glass" data-shrink style="position:static;flex:1;overflow:hidden">${t.note ? `<b>${tx(t.note.title)}</b>${tx(t.note.text, false)}` : tx(t.sub, false)}</div>` : ''}</div>
${call(A, 92, C.ink, 'left:76px;top:1186px')}`
  },
  cta: (s, t, x) => {
    const { A } = x
    return `${x.noBg ? '' : accentBg(A)}${ringLine(700, 60, 420, palette(A).lightLogo ? 'rgba(255,255,255,.35)' : 'rgba(29,44,55,.25)', 2)}${spark(930, 500, 56, palette(A).lightLogo ? '#fff' : C.ink)}${spark(110, 1000, 28, palette(A).lightLogo ? '#fff' : C.ink)}
${s.cutout ? cutout(x.photo, 180, 470, 760, 700) : photo(s, x.photo, 76, 560, 928, 470, '40px', 'border:1.5px solid rgba(255,255,255,.7)')}
${eyebrow(t.eyebrow, 76, 178, 'glass')}
<h1 data-fit="300" style="left:76px;top:262px;width:930px;color:${palette(A).onAccent};font-size:100px">${hl(t.headline).replace(/class="hl"/g, `class="hl" style="color:${palette(A).accentOnAccent}"`).replace(/class="pill"/g, `class="pill" style="background:${palette(A).onAccent};color:${A}"`)}</h1>
${call(palette(A).lightLogo ? '#FFFFFF' : C.ink, 124, palette(A).onAccent, 'left:76px;top:1110px')}`
  },
}

/* ---------------- newer layouts: drawn natively at 4:5, 1:1 and 9:16 ---------------- */
type WideTemplate = 'full' | 'band' | 'panel' | 'poster' | 'stat' | 'brief'
const WIDE: WideTemplate[] = ['full', 'band', 'panel', 'poster', 'stat', 'brief']
export const isWide = (t: DesignTemplate): t is WideTemplate => (WIDE as string[]).includes(t)
/** Which background the layout has, for the landscape version. */
const TONE: Record<DesignTemplate, 'light' | 'dark' | 'accent'> = { hero: 'light', cards: 'light', band: 'light', stat: 'light', brief: 'light', list: 'dark', full: 'dark', panel: 'dark', cta: 'accent', poster: 'accent' }

function wide(s: DesignSpec, t: DesignFields, x: Ctx, H: number): string {
  const { A } = x
  const K = palette(A)
  const sq = H === 1080
  const tall = H === 1920
  // Stories keep the top and bottom clear for Instagram's own buttons.
  const top = tall ? 250 : 66
  const bottom = tall ? 330 : 56
  const M = 76
  const points = (t.chips.length ? t.chips : t.items.length ? t.items : t.cards.map((c) => (c.text ? `${c.title}: ${c.text}` : c.title))).slice(0, 5)
  const n = points.length
  // More facts, slightly smaller type; the column still shrinks to fit if it has to.
  const fs = (few: number) => Math.round((tall ? few + 5 : few) * (n >= 5 ? 0.88 : n === 4 ? 0.94 : 1))
  const lead = (max = '', style = '') => (t.sub ? `<div class="lead" style="margin-top:18px;${max ? `max-width:${max};` : ''}${style}">${tx(t.sub, false)}</div>` : '')
  const lab = (color: string) => (t.eyebrow ? `<div class="eyebrow" style="color:${color}"><i></i>${tx(t.eyebrow)}</div>` : '')
  const head = (color: string, accent: string, size: number, pill = A, onPill = K.onAccent) =>
    `<h1 style="color:${color};font-size:${size}px">${hl(t.headline).replace(/class="hl"/g, `class="hl" style="color:${accent}"`).replace(/class="pill"/g, `class="pill" style="background:${pill};color:${onPill}"`)}</h1>`
  const pts = (color: string, mark = 'check', size = fs(30)) => points.map((p, i) => `<div class="pt" style="font-size:${size}px">${icon(mark === 'own' ? s.icons[i] || 'check' : mark, size + 6, color)}<span>${fact(p)}</span></div>`).join('')
  const logo = (white: boolean, extra = '') => `<img class="logo" style="left:${M}px;top:${top}px;${extra}" src="${ASSET_BASE}${white ? 'logo_white' : 'logo_navy'}.svg">`
  const img = (style: string, imgStyle = '', inset = 0) => (x.photo ? `<div class="deco" style="overflow:hidden;${style}"><img src="${esc(x.photo)}"${keep(s, inset)} style="width:100%;height:100%;object-fit:cover;object-position:${esc(s.focus || '50% 40%')};display:block;${imgStyle}"></div>` : '')
  const box = (l: number, y: number, w: number, h: number, inner: string, cls = '') => `<div class="box ${cls}" data-box style="left:${l}px;top:${y}px;width:${w}px;height:${h}px">${inner}</div>`
  const end = (dark: boolean) => call(A, sq ? 86 : 100, dark ? '#fff' : C.ink, `margin-top:${sq ? 24 : 32}px`)
  const gap = (n: number) => `<div style="height:${n}px"></div>`
  const grow = '<div class="grow"></div>'
  const y0 = top + 96 // below the logo
  const room = H - bottom - y0

  switch (s.template) {
    case 'full':
      return `<div class="deco" style="inset:0;background:#1C2C38"></div>${x.photo ? `<div class="deco" data-above style="left:0;top:0;width:1080px;height:${Math.round(H * 0.6)}px;overflow:hidden"><img src="${esc(x.photo)}"${keep(s)} style="width:100%;height:100%;object-fit:cover;object-position:${esc(s.focus || '50% 40%')};display:block"><div class="deco" style="inset:0;background:linear-gradient(0deg,#1C2C38 0,rgba(28,44,56,.88) 110px,rgba(28,44,56,0) 270px)"></div></div>` : ''}
<div class="deco" style="left:0;top:0;width:14px;height:100%;background:${A}"></div>
${x.photo ? '' : logo(true)}
${box(M, y0, 928, room, `${grow}<div class="row">${lab('#fff') || '<span></span>'}${x.photo ? `<img src="${ASSET_BASE}logo_white.svg" style="height:54px">` : ''}</div>${gap(16)}${head('#fff', K.accentOnDark, sq ? (n > 3 ? 62 : 78) : n > 3 ? 74 : 90)}${n > 3 ? '' : lead()}${gap(20)}<div style="display:flex;flex-wrap:wrap;gap:12px">${points.map((p, i) => chip(p, s.icons[i] || 'check', 'glass dark')).join('')}</div>${end(true)}`, 'on-dark')}`

    case 'band': {
      const ph = Math.round(H * (sq ? 0.4 : tall ? 0.42 : 0.44))
      return `<div class="deco" style="inset:0;background:#FBFCFD"></div>${glow(620, H - 420, 560, A, 0.2, 120)}
${x.photo ? `<div class="deco" style="left:-90px;top:-${ph}px;width:1260px;height:${ph * 2 + 26}px;border-radius:0 0 50% 50% / 0 0 16% 16%;background:${A}"></div>` : ''}
${x.photo ? `<div class="deco" style="left:-90px;top:-${ph}px;width:1260px;height:${ph * 2}px;border-radius:0 0 50% 50% / 0 0 16% 16%;overflow:hidden"><img src="${esc(x.photo)}"${keep(s)} style="position:absolute;left:90px;top:${ph}px;width:1080px;height:${ph}px;object-fit:cover;object-position:${esc((s.focus || '50% 40%').replace(/^\S+/, '50%'))}"></div>` : logo(false)}
${box(M, x.photo ? ph + 50 : y0, 928, H - bottom - (x.photo ? ph + 50 : y0), `<div class="row">${lab(C.navy) || '<span></span>'}${x.photo ? `<img src="${ASSET_BASE}logo_navy.svg" style="height:54px">` : ''}</div>${gap(16)}${head(C.ink, K.accentOnLight, sq ? 64 : 80)}${lead()}${gap(16)}<div class="pts">${pts(K.accentOnLight, 'own')}</div>${grow}${end(false)}`)}`
    }

    case 'panel': {
      const pw = x.photo ? 600 : 1080
      return `${img(`left:${pw - 40}px;top:0;width:${1080 - pw + 40}px;height:${H}px`)}
<div class="deco" style="left:0;top:0;width:${pw}px;height:${H}px;background:linear-gradient(165deg,#2B4050,#1B2A35);box-shadow:20px 0 60px rgba(10,20,28,.35)"></div>
<div class="deco" style="left:${pw - 12}px;top:0;width:12px;height:${H}px;background:${A}"></div>
${logo(true, 'height:54px')}
${box(M, y0 + 10, pw - M - 60, room - 10, `${lab('#fff')}${gap(18)}${head('#fff', K.accentOnDark, sq ? 62 : 74)}${lead('', 'font-size:27px')}${gap(20)}<div class="pts">${pts(K.accentOnDark, 'check', fs(29))}</div>${grow}${gap(22)}${call(A, 62, '#fff')}`, 'on-dark')}`
    }

    case 'poster': {
      const on = K.onAccent
      const size = sq ? 340 : 430
      const under = bottom + (sq ? 138 : 178) // the circle sits above the phone number
      return `<div class="deco" style="inset:0;background:${A}"></div>
${x.photo ? img(`right:44px;bottom:${under}px;width:${size}px;height:${size}px;border-radius:50%;border:12px solid ${on}`, 'filter:grayscale(1) contrast(1.08)', 0.1) : ringLine(720, H - 420, 520, on, 3)}
${logo(K.lightLogo)}
${box(M, y0 + 6, 928, room - 6, `${lab(on).replace(`background:${A}`, `background:${on}`)}${gap(18)}${head(on, K.accentOnAccent, sq ? 92 : 112, on, A)}${lead('860px', `color:${on};opacity:.92`)}${gap(22)}<div class="pts" style="width:${x.photo ? 928 - size - 10 : 760}px">${pts(on, 'check', fs(28)).replace(/class="pt" style="/g, `class="pt" style="color:${on};border-color:${on}55;`)}</div>${grow}${gap(22)}${call(K.lightLogo ? '#FFFFFF' : C.ink, sq ? 86 : 104, on)}`)}`
    }

    case 'stat': {
      const st = statOf(t)
      const rest = points.filter((p) => p !== st?.label)
      const v = st?.value || ''
      const vs = Math.min(sq ? 210 : n > 3 ? 260 : 320, Math.floor(1560 / Math.max(3, v.length)))
      return `<div class="deco" style="inset:0;background:#fff"></div>
<div class="deco" style="left:0;top:0;width:1080px;height:${Math.round(H * 0.5)}px;background:linear-gradient(180deg,${A}2b,${A}00)"></div>${ringLine(760, -160, 520, `${A}55`, 2)}
${logo(false)}
${box(M, y0 + 8, 928, room - 8, `${lab(C.navy)}${gap(12)}${v ? `<div style="font:700 ${vs}px/1 P;letter-spacing:-.055em;color:${K.accentOnLight};white-space:nowrap;margin-left:-8px">${esc(v)}</div><div style="font:400 32px/1.35 P;color:${C.body};margin-top:10px;max-width:820px">${tx(st!.label, false)}</div>` : ''}${grow}${head(C.ink, K.accentOnLight, sq ? 58 : 72)}${lead()}${gap(16)}<div class="pts">${rest.map((p) => `<div class="pt" style="font-size:${fs(29)}px">${icon('check', 34, K.accentOnLight)}<span>${fact(p)}</span></div>`).join('')}</div>${end(false)}`)}`
    }

    default: {
      // brief
      return `<div class="deco" style="inset:0;background:#F4F1EA"></div><div class="deco" style="left:0;bottom:0;width:1080px;height:22px;background:${A}"></div>
${logo(false)}
<div class="deco" style="left:${M}px;top:${y0 - 8}px;width:928px;height:3px;background:${C.ink}"></div>
${box(M, y0 + 22, 928, room - 22 - 14, `${lab(C.navy)}${gap(20)}${head(C.ink, K.accentOnLight, sq ? 78 : 98)}${lead()}${grow}${gap(20)}<div class="pts">${points.map((p, i) => `<div class="pt" style="align-items:center;font-size:${fs(31)}px;padding:${sq ? 12 : n > 3 ? 16 : 22}px 0"><span class="num" style="font-size:${sq ? 56 : 72}px;line-height:1;color:${K.accentOnLight};width:86px;flex:none">${i + 1}</span><span>${fact(p)}</span></div>`).join('')}</div>${end(false)}`)}`
    }
  }
}

/* ---------------- square and landscape ---------------- */
function split(s: DesignSpec, t: DesignFields, x: Ctx, W: number, H: number) {
  const { A } = x
  const land = W > H
  const K = palette(A)
  const kind = TONE[s.template] || 'light'
  // "onDark" = white text and white logo; a light accent colour (e.g. yellow) gets dark text instead
  const onDark = kind === 'dark' || (kind === 'accent' && K.lightLogo)
  const bg = kind === 'dark' ? darkBg(A) : kind === 'accent' ? accentBg(A) : lightBg(A)
  const pw = land ? 400 : 420, ph = land ? 560 : 740
  const px = x.photo ? W - pw - (land ? 44 : 64) : W - 40, py = land ? 35 : 250
  const lines = s.template === 'list' ? t.items : s.template === 'cards' ? t.cards.map((k) => k.title) : t.chips
  const n = land ? 0 : 3
  const pic = !x.photo ? '' : s.cutout
    ? ringLine(px - 40, py + 40, pw + 80, onDark ? 'rgba(255,255,255,.3)' : `${A}66`) + cutout(x.photo, px - 30, py - 20, pw + 60, ph + 20)
    : ringLine(px - 30, py - 30, pw + 60, onDark ? 'rgba(255,255,255,.3)' : `${A}66`) + photo(s, x.photo, px, py, pw, ph, `${pw / 2}px ${pw / 2}px 36px 36px`)
  const x0 = land ? 52 : 76, top = land ? 180 : 200
  const z = land ? 0.66 : 0.9
  const head = hl(t.headline)
  return `${bg}${pic}${x.photo ? spark(px + pw - (land ? 40 : 60), py - (land ? 0 : 30), land ? 34 : 50, onDark ? '#fff' : kind === 'accent' ? C.ink : A) : ''}
<img class="logo" style="left:${x0}px;top:${land ? 38 : 70}px;height:${land ? 44 : 58}px" src="${ASSET_BASE}${onDark ? 'logo_white' : 'logo_navy'}.svg">
${land && t.eyebrow ? `<div class="eyebrow glass ${onDark ? 'dark' : ''}" style="left:${x0}px;top:108px;zoom:.8"><i></i>${tx(t.eyebrow)}</div>` : ''}
<h1 data-fit="${land ? 250 : 380}" style="left:${x0}px;top:${top}px;width:${px - x0 - 50}px;font-size:${land ? 62 : 76}px;color:${kind === 'accent' ? K.onAccent : onDark ? '#fff' : C.ink}">${kind === 'accent' ? head.replace(/class="hl"/g, `class="hl" style="color:${K.accentOnAccent}"`).replace(/class="pill"/g, `class="pill" style="background:${K.onAccent};color:${A}"`) : kind === 'dark' ? head.replace(/class="hl"/g, `class="hl" style="color:${K.accentOnDark}"`) : head}</h1>
<div class="chips" data-below="h1" style="left:${x0}px;top:620px;width:${(px - x0 - 30) / z}px;gap:14px;zoom:${z}">${lines.slice(0, n).map((c, i) => chip(c, s.template === 'list' ? 'check' : s.icons[i] || 'check', onDark ? 'glass dark' : 'glass')).join('')}</div>
${call(kind === 'accent' ? (K.lightLogo ? '#FFFFFF' : C.ink) : A, land ? 72 : 62, kind === 'accent' ? K.onAccent : onDark ? '#fff' : C.ink, `left:${x0}px;bottom:${land ? 40 : 60}px`)}`
}

/** A complete HTML document for one post. It sets document.title to "done" once fonts and fitting are finished. */
export function designHtml(spec: DesignSpec, lang: DesignLang, fmt: DesignFormat, opts: { exporter?: boolean } = {}): string {
  const { w: W, h: H } = FORMAT_SIZE[fmt]
  const A = spec.color || C.navy
  const raw: DesignFields = { ...emptyFields(), ...((lang === 'ta' && spec.ta) || spec.en) }
  const t: DesignFields = { ...raw, chips: raw.chips.filter((c) => c.trim()), items: raw.items.filter((c) => c.trim()), cards: raw.cards.filter((c) => c.title.trim() || c.text.trim()) }
  const x: Ctx = { A, lang, noBg: false, photo: photoUrl(spec.photo) }
  const dark = spec.template === 'list' || (spec.template === 'cta' && palette(A).lightLogo)
  // The square list and cards only have room for three short lines, so fuller posts use a layout that shows every fact.
  if (fmt === 'square' && !spec.cutout && (spec.template === 'list' || spec.template === 'cards') && (t.items.length > 3 || t.cards.some((c) => c.text))) {
    spec = { ...spec, template: spec.template === 'list' ? 'panel' : 'brief' }
    if (!t.chips.length || t.chips.length < t.items.length) t.chips = t.items
  }
  let body: string
  if (isWide(spec.template) && fmt !== 'fb_landscape') {
    body = wide(spec.template === 'stat' && !statOf(t) ? { ...spec, template: 'brief' } : spec, t, x, H)
  } else if (fmt === 'ig_post' || fmt === 'story') {
    const inner = (T[spec.template as Exclude<DesignTemplate, WideTemplate>] || T.hero)(spec, t, { ...x, noBg: fmt === 'story' })
    const full = spec.template === 'list' ? darkBg(A) : spec.template === 'cta' ? accentBg(A) : lightBg(A)
    body = `${fmt === 'story' ? `<div class="deco" style="inset:0;transform:scaleY(1.42);transform-origin:top">${full}</div>` : ''}<div class="stage" style="top:${fmt === 'story' ? 285 : 0}px">${inner}<img class="logo" src="${ASSET_BASE}${dark ? 'logo_white' : 'logo_navy'}.svg"></div>`
  } else {
    body = split(spec, t, x, W, H)
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>loading</title><style>${css(A, W, H)}</style></head><body>${body}
${opts.exporter ? `<script src="${ASSET_BASE}html-to-image.js"></script>` : ''}
<script>
(async () => {
  try { await document.fonts.ready; } catch (e) {}
  await Promise.all([...document.images].map((im) => im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; })));
  for (const el of document.querySelectorAll("[data-fit]")) {
    const max = +el.dataset.fit; let fs = parseFloat(getComputedStyle(el).fontSize);
    while ((el.scrollHeight > max || el.scrollWidth > el.clientWidth + 2) && fs > 20) { fs -= 2; el.style.fontSize = fs + "px"; }
  }
  // New layouts: shrink the whole column together until it fits, headline first.
  for (const el of document.querySelectorAll("[data-box]")) {
    const h = el.querySelector("h1"); const over = () => el.scrollHeight > el.clientHeight + 1 || (h && h.scrollWidth > h.clientWidth + 2);
    let fs = h ? parseFloat(getComputedStyle(h).fontSize) : 0; const min = fs * 0.62;
    while (h && over() && fs > min) { fs -= 2; h.style.fontSize = fs + "px"; }
    let z = 1;
    while (over() && z > 0.6) { z -= 0.03; for (const c of el.children) if (c.tagName !== "H1" && !c.classList.contains("grow")) c.style.zoom = z; }
    while (h && over() && fs > 26) { fs -= 2; h.style.fontSize = fs + "px"; }
  }
  for (const el of document.querySelectorAll("[data-below]")) {
    let floor = 0;
    for (const sel of el.dataset.below.split(",")) for (const o of document.querySelectorAll(sel)) if (o !== el && o.parentElement === el.parentElement) floor = Math.max(floor, o.offsetTop + o.offsetHeight + 34);
    if (el.offsetTop < floor) el.style.top = floor + "px";
  }
  // "Full photo": the picture ends where the words begin, so nobody's face is behind text.
  for (const el of document.querySelectorAll("[data-above]")) {
    const first = document.querySelector(".box > :not(.grow)"); if (!first) continue;
    const top = first.getBoundingClientRect().top; el.style.height = Math.max(innerHeight * 0.34, top + 90) + "px"; el.dataset.safe = top;
  }
  for (const el of document.querySelectorAll("[data-shrink]")) { let fs = parseFloat(getComputedStyle(el).fontSize) + 4; do { el.style.fontSize = fs + "px"; fs -= 1; } while (el.scrollHeight > el.clientHeight + 1 && fs > 14); }
  // Crop so whole heads stay in the frame: try every position and keep the best.
  for (const im of document.querySelectorAll("img[data-faces]")) {
    const W = im.clientWidth, H = im.clientHeight, iw = im.naturalWidth, ih = im.naturalHeight; if (!W || !H || !iw) continue;
    const s = Math.max(W / iw, H / ih), w = iw * s, h = ih * s, inset = +im.dataset.inset || 0;
    const safe = im.closest("[data-above]"); const bottom = safe ? Math.min(H, +safe.dataset.safe) : H * (1 - inset);
    const heads = JSON.parse(im.dataset.faces).map(([x, y, a, b]) => ({ l: (x - a * 0.25) / 100 * w, r: (x + a * 1.25) / 100 * w, t: Math.max(0, (y - b * 0.45) / 100 * h), b: (y + b * 1.12) / 100 * h }));
    let best = -1e9, bx = 0, by = 0;
    for (let i = 0; i <= 60; i++) for (let j = 0; j <= 30; j++) {
      const X = (w - W) * i / 60, Y = (h - H) * j / 30; let score = 0, cx = 0, cy = 0, n = 0;
      for (const f of heads) {
        const area = (f.r - f.l) * (f.b - f.t);
        const vw = Math.max(0, Math.min(f.r, X + W * (1 - inset)) - Math.max(f.l, X + W * inset)), vh = Math.max(0, Math.min(f.b, Y + bottom) - Math.max(f.t, Y + H * inset * 0.6));
        const seen = vw * vh / area, size = Math.sqrt(area) / Math.sqrt(W * H);
        if (seen > 0.97) { score += 1 + size; cx += (f.l + f.r) / 2 - X; cy += (f.t + f.b) / 2 - Y; n++; } else if (seen > 0.03) score -= 1.1 * Math.min(seen, 1 - seen) * 2 + 0.35;
      }
      if (n) score -= 0.5 * Math.abs(cx / n - W / 2) / W + 0.4 * Math.abs(cy / n - bottom * 0.42) / H; else score -= 3;
      if (score > best) { best = score; bx = X; by = Y; }
    }
    im.style.objectPosition = -bx + "px " + -by + "px";
  }
  document.title = "done";
})();
</script></body></html>`
}
