// Shared between the browser and the server.

export type Platform = 'instagram' | 'facebook' | 'youtube' | 'tiktok' | 'phone'

/** waiting → working → done | failed. 'sent' = uploaded and handed over (YouTube scheduled, TikTok draft in inbox). */
export type TargetState = 'waiting' | 'working' | 'sent' | 'done' | 'failed'

export interface MediaFile {
  /** Path in the private Vercel Blob store (schedule/media/...). */
  path: string
  type: 'image' | 'video'
  bytes?: number
  /** Picture description for people using a screen reader. */
  alt?: string
}

/** Extras under "More options". Instagram unless noted. */
export interface PostOptions {
  /** Accounts invited to share the post on their own profile (up to 3). */
  collaborators?: string[]
  /** People tagged on the photo, reel or story. */
  tags?: string[]
  /** Added right after posting (Instagram and Facebook). */
  firstComment?: string
  /** Reel cover: the moment in the video, in milliseconds. */
  cover?: number
  /** Tag the BOSS office, taken from the Facebook Page's address. */
  location?: boolean
  aiLabel?: boolean
  /** Reel shown to non-followers first; Instagram shares it with everyone if it does well. */
  trial?: boolean
  commentsOff?: boolean
}

export interface Target {
  state: TargetState
  error?: string
  /** Posted, but something extra (like the first comment) didn't work. */
  note?: string
  /** Instagram and Facebook: post | reel | story. */
  as?: 'post' | 'reel' | 'story'
  /** YouTube title and visibility. */
  title?: string
  privacy?: 'public' | 'unlisted'
  /** Ids returned by the platform while working and after posting. */
  containers?: string[]
  carousel?: string
  remoteId?: string
  link?: string
  at?: number
  lockUntil?: number
  tries?: number
}

export interface ScheduleItem {
  id: string
  created: number
  updated: number
  title: string
  /** Post time, ms since epoch. */
  when: number
  caption: string
  /** Emptied a week after everything is posted, to stay inside the free storage. */
  media: MediaFile[]
  /** How many files it had (kept after the files are cleared). */
  count?: number
  hasVideo?: boolean
  /** A draft sits on the calendar but never goes out until someone presses Approve. */
  draft?: boolean
  options?: PostOptions
  /** Instagram account id it goes out on (and its Facebook Page). Older items have none: the main account. */
  account?: string
  /** Its @name, when it isn't the main account. */
  accountName?: string
  /** Read from Instagram to fill the calendar; not part of the saved queue. */
  history?: boolean
  /** Small preview picture for the calendar: a data URL, or Instagram's own link for history. */
  thumb?: string
  targets: Partial<Record<Platform, Target>>
}

export interface InstagramAccount {
  id: string
  username: string
  main: boolean
}

export interface AccountStatus {
  ready: boolean
  name?: string
  problem?: string
  /** Settings missing on the server (Vercel environment variables). */
  missing?: string[]
  /** Connected at zernio.com rather than by signing in here. */
  via?: 'zernio'
  /** Instagram: every account the site can post to, the main one first. */
  accounts?: InstagramAccount[]
}

export interface ScheduleState {
  items: ScheduleItem[]
  accounts: Record<Exclude<Platform, 'phone'>, AccountStatus>
}

export const PLATFORM_NAME: Record<Platform, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  youtube: 'YouTube Shorts',
  tiktok: 'TikTok',
  phone: 'Post from phone',
}

export function isFinal(t: Target) {
  return t.state === 'done' || t.state === 'failed' || t.state === 'sent'
}
