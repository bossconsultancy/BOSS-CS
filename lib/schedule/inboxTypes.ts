export type Light = 'green' | 'yellow' | 'red'

export interface Line {
  me: boolean
  text: string
  at: number
}
export interface Thread {
  id: string
  kind: 'comment' | 'message'
  place: 'instagram' | 'facebook'
  /** The Page behind the account (used to answer). */
  page: string
  account: string
  name: string
  /** Who to answer (private messages). */
  to?: string
  lines: Line[]
  at: number
  /** Waiting for an answer. */
  open: boolean
  done: boolean
  /** Meta only allows answers within 24 hours of the person's last message. */
  late: boolean
  hidden?: boolean
  post?: { text: string; link?: string; thumb?: string }
  link?: string
}
export interface InboxState {
  threads: Thread[]
  /** What couldn't be read, in plain words. */
  problems: string[]
  facts: string
}
export interface Draft {
  id: string
  light: Light
  reply: string
  why: string
}
