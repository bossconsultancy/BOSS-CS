import { NextRequest, NextResponse } from 'next/server'
import { BRAND } from '@/lib/social/brand'
import { completeJson, friendlyError, textProvider } from '@/lib/social/openai'
import { rateLimit } from '@/lib/social/limit'
import { TAMIL_STYLE } from '@/lib/social/tamil'
import { emptyFields, PHOTO_LIBRARY, TEMPLATES, type DesignFields } from '@/lib/social/design/templates'

export const maxDuration = 60

// Words on a code-built design post: change them from a plain-language request, or write the Tamil version.
// Only text is sent to the AI (cheap); the design itself is drawn in the browser.

const FIELD_RULES = `The post's words are JSON fields:
- eyebrow: small label, 2 to 4 words
- headline: 4 to 8 words, sentence case (not all capitals). Mark ONE emotional word or short phrase with [square brackets] (shown in elegant italic in the department colour). Optionally mark ONE short hook word with {curly braces} (shown in a solid pill), only when it fits, e.g. {Free}. Never use both on the same words.
- sub: one sentence, at most about 18 words (hero layout only)
- chips: up to 5 facts or benefits. A fact is "Label: detail", up to 14 words; keep that shape and every figure
- items: up to 5 facts, the same shape as chips (when both lists say the same things, keep them the same)
- cards: up to 4 { title (1 to 3 words), text (at most 7 words) } (cards layout)
- note: { title, text } or null, a short note beside the photo (cards layout)
- stat: { value, label } or null, the one big number and what it means (big number layout); keep the value exactly
- cta: button text, 2 to 4 words
- caption: 2 to 4 sentences for the social media caption, ending with ${BRAND.phone} and ${BRAND.website}
Never invent prices, dates, deadlines, seats, statistics, approvals, guarantees or results. Keep every fact that is already there. Never use long dashes.`

const str = (v: unknown, f = '') => (typeof v === 'string' ? v.trim() : f)
const arr = (v: unknown, f: string[]) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x: string) => x.trim()).filter(Boolean) : f)

function clean(raw: Record<string, unknown>, before: DesignFields): DesignFields {
  const cards = Array.isArray(raw.cards)
    ? (raw.cards as Record<string, unknown>[]).map((c) => ({ title: str(c?.title), text: str(c?.text) })).filter((c) => c.title).slice(0, 4)
    : before.cards
  const note = raw.note && typeof raw.note === 'object' ? { title: str((raw.note as Record<string, unknown>).title), text: str((raw.note as Record<string, unknown>).text) } : raw.note === null ? null : before.note
  const nd = (s: string) => s.replace(/\s*[—–]\s*/g, ', ')
  return {
    ...emptyFields(),
    eyebrow: nd(str(raw.eyebrow, before.eyebrow)),
    headline: nd(str(raw.headline, before.headline)),
    sub: nd(str(raw.sub, before.sub)),
    chips: arr(raw.chips, before.chips).slice(0, 5).map(nd),
    items: arr(raw.items, before.items).slice(0, 5).map(nd),
    cards: cards.map((c) => ({ title: nd(c.title), text: nd(c.text) })),
    note: note && note.title ? { title: nd(note.title), text: nd(note.text) } : null,
    stat: raw.stat && typeof raw.stat === 'object' && str((raw.stat as Record<string, unknown>).value) ? { value: str((raw.stat as Record<string, unknown>).value), label: nd(str((raw.stat as Record<string, unknown>).label)) } : raw.stat === null ? null : before.stat,
    cta: nd(str(raw.cta, before.cta)),
    caption: nd(str(raw.caption, before.caption)),
  }
}

export async function POST(request: NextRequest) {
  const limited = rateLimit(request, 'text')
  if (limited) return limited
  let b: { mode?: 'edit' | 'tamil'; fields?: DesignFields; instruction?: string; template?: string; photo?: string }
  try {
    b = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }
  const fields = { ...emptyFields(), ...(b.fields || {}) } as DesignFields
  if (!textProvider()) return NextResponse.json({ error: 'This needs the AI text service, which isn’t switched on.' }, { status: 503 })

  try {
    if (b.mode === 'tamil') {
      const out = await completeJson(
        `You rewrite the words of a ${BRAND.name} social media post into Tamil.\n${TAMIL_STYLE}\n${FIELD_RULES}\nKeep the same fields and the same number of chips, items and cards. Keep the [ ] and { } marks on the matching Tamil words. Tamil is long: keep every field as short as the English or shorter.\nReturn ONLY the JSON object with the same keys.`,
        `Rewrite these fields in natural Tamil:\n${JSON.stringify(fields, null, 1)}`,
      )
      return NextResponse.json({ fields: clean(JSON.parse(out.replace(/^```json\s*|\s*```$/g, '')), fields) })
    }

    const instruction = str(b.instruction).slice(0, 1500)
    if (instruction.length < 2) return NextResponse.json({ error: 'Say what you would like changed.' }, { status: 400 })
    const out = await completeJson(
      `You edit one ${BRAND.name} social media post. The design is drawn in code from these fields, so you can change the words, and if the person asks for it, also the layout and the photo.
${FIELD_RULES}
Layouts (template): ${TEMPLATES.map((t) => `"${t.id}" = ${t.use}`).join('; ')}.
Photos (photo): ${PHOTO_LIBRARY.map((p) => `"${p.id}" (${p.label})`).join(', ')}.
Do exactly what the person asks and keep everything else as it is. Keep the language the fields are in (Tamil stays Tamil${'; '}English stays English).
Return ONLY JSON: { "fields": { ...all the fields... }, "template": "<id or empty to keep>", "photo": "<id or empty to keep>" }.`,
      `Current layout: ${b.template || 'hero'}. Current photo: ${b.photo || 'none'}.\nCurrent fields:\n${JSON.stringify(fields, null, 1)}\n\nChange requested:\n${instruction}`,
    )
    const raw = JSON.parse(out.replace(/^```json\s*|\s*```$/g, '')) as { fields?: Record<string, unknown>; template?: string; photo?: string }
    const template = TEMPLATES.some((t) => t.id === raw.template) ? raw.template : undefined
    const photo = PHOTO_LIBRARY.some((p) => p.id === raw.photo) ? raw.photo : undefined
    return NextResponse.json({ fields: clean(raw.fields || {}, fields), template, photo })
  } catch (error) {
    const { message, status } = friendlyError(error, 'Couldn’t change the words')
    return NextResponse.json({ error: message }, { status })
  }
}
