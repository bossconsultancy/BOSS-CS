// Shared between the browser and the server.

export type Platform = 'instagram' | 'youtube' | 'tiktok' | 'phone'

/** waiting → working → done | failed. 'sent' = uploaded and handed over (YouTube scheduled, TikTok draft in inbox). */
export type TargetState = 'waiting' | 'working' | 'sent' | 'done' | 'failed'

export interface MediaFile {
  /** Path in the private Vercel Blob store (schedule/media/...). */
  path: string
  type: 'image' | 'video'
  bytes?: number
}

export interface Target {
  state: TargetState
  error?: string
  /** Instagram: post | reel | story. */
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
  media: MediaFile[]
  /** Small preview picture (data URL) for the calendar. */
  thumb?: string
  targets: Partial<Record<Platform, Target>>
}

export interface AccountStatus {
  ready: boolean
  name?: string
  problem?: string
  /** Settings missing on the server (Vercel environment variables). */
  missing?: string[]
}

export interface ScheduleState {
  items: ScheduleItem[]
  accounts: Record<Exclude<Platform, 'phone'>, AccountStatus>
}

export const PLATFORM_NAME: Record<Platform, string> = {
  instagram: 'Instagram',
  youtube: 'YouTube Shorts',
  tiktok: 'TikTok',
  phone: 'Post from phone',
}

export function isFinal(t: Target) {
  return t.state === 'done' || t.state === 'failed' || t.state === 'sent'
}
