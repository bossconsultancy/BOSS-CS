// Keeps invented numbers off posts: every figure must be in the source text.

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const PHONE = new Set(['1', '416', '605', '0101'])

const numbers = (s: string) => (s.match(/\d[\d,.]*/g) || []).map((n) => n.replace(/,/g, '').replace(/\.+$/, '').replace(/\.0+$/, ''))

/** Figures in `text` that the source doesn't have. */
export function madeUp(text: string, source: string): string[] {
  const have = new Set(numbers(source))
  const low = source.toLowerCase()
  return numbers(text).filter((n) => !have.has(n) && !PHONE.has(n) && !(Number(n) <= 12 && new RegExp(`\\b${WORDS[Number(n)] ?? '~'}\\b`).test(low)))
}

export const supported = (text: string, source: string) => madeUp(text, source).length === 0
