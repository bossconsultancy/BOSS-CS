// Hashtags on every BOSS caption: the team's own five first, then a few about the topic.

export const ALWAYS = ['fyp', 'tamil', 'canada', 'boss', 'refugee']
/** Instagram (since December 2025) and TikTok (since August 2025) take 5 on a post. */
export const TAG_LIMIT = 5
const TOPIC = 5

/** "#fyp #tamil … #SuperVisa": the fixed ones, then up to five about the post. */
export function tagLine(topic: string[]): string {
  const seen = new Set(ALWAYS)
  const more = topic
    .map((t) => t.replace(/[^\p{L}\p{M}\p{N}_]/gu, ''))
    .filter((t) => t && !/osap|studentloan/i.test(t) && !seen.has(t.toLowerCase()) && Boolean(seen.add(t.toLowerCase())))
  return [...ALWAYS, ...more.slice(0, TOPIC)].map((t) => `#${t}`).join(' ')
}

// "#12" is a number, not a hashtag.
const TAG = /(^|[\s(])#(?=[\p{N}_]*\p{L})[\p{L}\p{M}\p{N}_]+/gu
export const countTags = (text: string) => (text.match(TAG) || []).length

/** Keeps the first hashtags and drops the rest; every other word stays as it is. */
export function limitTags(text: string, max = TAG_LIMIT): string {
  let n = 0
  if (countTags(text) <= max) return text
  return text.replace(TAG, (m, before: string) => (++n <= max ? m : before === '(' ? before : before.replace(/[^\n]/g, ''))).replace(/[ \t]+$/gm, '').trimEnd()
}
