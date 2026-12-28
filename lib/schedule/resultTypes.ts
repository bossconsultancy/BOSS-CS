export type PostKind = 'reel' | 'post' | 'carousel' | 'story'

export interface PostStat {
  id: string
  acct: string
  kind: PostKind
  text: string
  at: number
  link?: string
  thumb?: string
  lang: 'en' | 'ta'
  views?: number
  reach?: number
  likes?: number
  comments?: number
  shares?: number
  saved?: number
  replies?: number
  follows?: number
  /** Average watch time, seconds. */
  watch?: number
  /** Share of people who left in the first 3 seconds, percent. */
  skip?: number
  /** Views on Facebook when it was shared there. */
  fb?: number
  seen: number
}
export interface DayStat {
  followers?: number
  views?: number
  reach?: number
  actions?: number
}
export interface Audience {
  at: number
  who: 'followers' | 'engaged'
  city: [string, number][]
  country: [string, number][]
  age: [string, number][]
  gender: [string, number][]
}
export interface ResultAccount {
  id: string
  username: string
  main: boolean
  followers: number
  audience?: Audience
  problem?: string
  /** Instagram has nothing older than this day. */
  oldest?: string
}
export interface Results {
  at: number
  accounts: ResultAccount[]
  /** account id → YYYY-MM-DD → that day's numbers */
  days: Record<string, Record<string, DayStat>>
  posts: PostStat[]
}
export interface ExpertReport {
  at: number
  headline: string
  summary: string
  working: string[]
  failing: string[]
  ideas: { title: string; hook: string; format: string; language: string; when: string; why: string }[]
  rewrites: { before: string; after: string; why: string }[]
}
