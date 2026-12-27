import 'server-only'
import { findPages, graph, MetaError, type MetaPage } from './instagram'
import { loadFile, saveFile, ScheduleError } from './store'
import type { InboxState, Line, Thread } from './inboxTypes'

// Comments and private messages from every BOSS Instagram account and Facebook Page, read live from Meta.
// Messages are never stored here: only which ones were marked done, and the facts the drafts may use.

const FILE = 'inbox'
const DAY = 24 * 3600_000
interface Saved {
  done: Record<string, number>
  facts: string
}
// Remembered for a few minutes: free storage allows 10,000 reads a month for the whole site.
let kept: { at: number; saved: Saved } | null = null
async function load(fresh = false): Promise<Saved> {
  if (!fresh && kept && Date.now() - kept.at < 10 * 60_000) return kept.saved
  const saved: Saved = { done: {}, facts: '', ...((await loadFile<Saved>(FILE)) ?? {}) }
  kept = { at: Date.now(), saved }
  return saved
}

type Who = { id?: string; name?: string; username?: string }
type List<T> = { data?: T[] }
interface IgComment { id: string; text?: string; username?: string; timestamp: string; hidden?: boolean; replies?: List<IgComment> }
interface IgPost { id: string; caption?: string; permalink?: string; thumbnail_url?: string; media_url?: string; media_type?: string; comments?: List<IgComment> }
interface FbComment { id: string; message?: string; from?: Who; created_time: string; is_hidden?: boolean; permalink_url?: string; comments?: List<FbComment> }
interface FbPost { id: string; message?: string; permalink_url?: string; full_picture?: string; comments?: List<FbComment> }
interface Conversation { id: string; link?: string; updated_time: string; participants?: List<Who>; messages?: List<{ id: string; message?: string; from?: Who; created_time: string; attachments?: List<unknown> }> }

const ms = (t: string) => +new Date(t)
function thread(t: Omit<Thread, 'at' | 'open' | 'done' | 'late'>, done: Record<string, number>): Thread {
  const lines = t.lines.sort((a, b) => a.at - b.at)
  const last = lines[lines.length - 1]
  const theirs = [...lines].reverse().find((l) => !l.me)?.at || 0
  const isDone = (done[t.id] || 0) >= theirs // a new message brings it back
  return { ...t, lines, at: last.at, open: !last.me && !isDone && !t.hidden && Date.now() - last.at < 30 * DAY, done: isDone, late: t.kind === 'message' && Date.now() - theirs > DAY - 5 * 60_000 }
}

async function igComments(p: MetaPage, done: Record<string, number>): Promise<Thread[]> {
  const r = await graph<List<IgPost>>(`${p.ig}/media`, { limit: '15', fields: 'id,caption,permalink,thumbnail_url,media_url,media_type,comments.limit(30){id,text,username,timestamp,hidden,replies.limit(20){id,text,username,timestamp}}' }, 'GET', p.token)
  return (r.data || []).flatMap((m) =>
    (m.comments?.data || [])
      .filter((c) => c.username !== p.username)
      .map((c) =>
        thread(
          {
            id: c.id, kind: 'comment', place: 'instagram', page: p.id, account: p.username || p.name, name: c.username ? `@${c.username}` : 'Someone', hidden: c.hidden,
            lines: [c, ...(c.replies?.data || [])].map((x): Line => ({ me: x.username === p.username, text: x.text || '', at: ms(x.timestamp) })),
            post: { text: (m.caption || '').slice(0, 300), link: m.permalink, thumb: m.thumbnail_url || (m.media_type === 'VIDEO' ? undefined : m.media_url) },
            link: m.permalink,
          },
          done
        )
      )
  )
}

async function fbComments(p: MetaPage, done: Record<string, number>): Promise<Thread[]> {
  const r = await graph<List<FbPost>>(`${p.id}/published_posts`, { limit: '12', fields: 'id,message,permalink_url,full_picture,comments.order(reverse_chronological).limit(25){id,message,from,created_time,is_hidden,permalink_url,comments.limit(15){id,message,from,created_time}}' }, 'GET', p.token)
  return (r.data || []).flatMap((m) =>
    (m.comments?.data || [])
      .filter((c) => c.from?.id !== p.id)
      .map((c) =>
        thread(
          {
            id: c.id, kind: 'comment', place: 'facebook', page: p.id, account: p.name, name: c.from?.name || 'Someone on Facebook', hidden: c.is_hidden,
            lines: [c, ...(c.comments?.data || [])].map((x): Line => ({ me: x.from?.id === p.id, text: x.message || '(picture or sticker)', at: ms(x.created_time) })),
            post: { text: (m.message || '').slice(0, 300), link: m.permalink_url, thumb: m.full_picture },
            link: c.permalink_url || m.permalink_url,
          },
          done
        )
      )
  )
}

async function messages(p: MetaPage, place: 'instagram' | 'messenger', done: Record<string, number>): Promise<Thread[]> {
  const r = await graph<List<Conversation>>(`${p.id}/conversations`, { platform: place, limit: '20', fields: 'id,link,updated_time,participants,messages.limit(8){id,message,from,created_time,attachments}' }, 'GET', p.token)
  return (r.data || []).flatMap((c) => {
    const mine = (w?: Who) => w?.id === p.id || w?.id === p.ig || (Boolean(w?.username) && w?.username === p.username)
    const them = c.participants?.data?.find((x) => !mine(x))
    const list = c.messages?.data || []
    if (!list.length || !them) return []
    return [
      thread(
        {
          id: c.id, kind: 'message', place: place === 'instagram' ? 'instagram' : 'facebook', page: p.id, account: place === 'instagram' ? p.username || p.name : p.name,
          name: them.username ? `@${them.username}` : them.name || 'Someone', to: them.id,
          lines: list.map((x): Line => ({ me: mine(x.from), text: x.message || (x.attachments ? '(picture, video or voice message)' : '(story reply or reaction)'), at: ms(x.created_time) })),
          link: place === 'instagram' ? 'https://www.instagram.com/direct/inbox/' : c.link ? `https://www.facebook.com${c.link}` : 'https://business.facebook.com/latest/inbox',
        },
        done
      ),
    ]
  })
}

/** Meta's wording is for developers; say what it means here. */
function plain(e: unknown, what: string): string {
  const code = e instanceof MetaError ? e.code : undefined
  const text = e instanceof Error ? e.message : ''
  if (code === 10 || code === 3 || code === 200 || code === 230 || /permission|advanced access|capability/i.test(text)) return `${what}: Meta hasn’t given the site permission yet.`
  if ([4, 17, 32, 613].includes(code || 0)) return `${what}: Meta asked for a pause. Try again in an hour.`
  return `${what}: ${text.slice(0, 160) || 'no answer from Meta'}`
}

export async function loadInbox(): Promise<InboxState> {
  const [pages, saved] = await Promise.all([findPages(), load()])
  const problems = new Map<string, string[]>()
  const threads: Thread[] = []
  await Promise.all(
    pages.flatMap((p) =>
      ([
        ['Instagram comments', () => igComments(p, saved.done)],
        ['Facebook comments', () => fbComments(p, saved.done)],
        ['Instagram messages', () => messages(p, 'instagram', saved.done)],
        ['Messenger', () => messages(p, 'messenger', saved.done)],
      ] as [string, () => Promise<Thread[]>][]).map(async ([what, get]) => {
        try {
          threads.push(...(await get()))
        } catch (e) {
          console.error('inbox:', what, p.username, e)
          const line = plain(e, what)
          problems.set(line, [...(problems.get(line) || []), p.username || p.name])
        }
      })
    )
  )
  return {
    threads: threads.sort((a, b) => Number(b.open) - Number(a.open) || b.at - a.at).slice(0, 300),
    problems: [...problems].map(([line, who]) => (who.length === pages.length && pages.length > 1 ? line : `${line} (${who.map((w) => `@${w}`).join(', ')})`)),
    facts: saved.facts,
  }
}

const pageOf = async (id: string) => {
  const p = (await findPages()).find((x) => x.id === id)
  if (!p) throw new ScheduleError('The site can’t use that account any more. Refresh the page.', 400)
  return p
}
const ID = /^[\w:=.-]{1,300}$/

/** Sends one answer a person has approved. */
export async function answer(t: { id: string; kind: string; place: string; page: string; to?: string; text: string }): Promise<void> {
  const p = await pageOf(t.page)
  const text = t.text.trim()
  if (!text) throw new ScheduleError('Write an answer first.', 400)
  if (!ID.test(t.id)) throw new ScheduleError('Refresh the page and try again.', 400)
  if (t.kind === 'message') {
    if (!t.to || !ID.test(t.to)) throw new ScheduleError('Refresh the page and try again.', 400)
    // Instagram counts bytes, and each Tamil letter is three.
    if (t.place === 'instagram' && Buffer.byteLength(text) > 1000) throw new ScheduleError('Too long for an Instagram message. Make it shorter.', 400)
    if (text.length > 2000) throw new ScheduleError('Too long for Messenger. Make it shorter.', 400)
    await graph(`${p.id}/messages`, { recipient: JSON.stringify({ id: t.to }), messaging_type: 'RESPONSE', message: JSON.stringify({ text }) }, 'POST', p.token)
  } else {
    if (text.length > 2200) throw new ScheduleError('That answer is too long.', 400)
    await graph(t.place === 'instagram' ? `${t.id}/replies` : `${t.id}/comments`, { message: text }, 'POST', p.token)
  }
}

export async function hideComment(t: { id: string; place: string; page: string; hide: boolean }): Promise<void> {
  const p = await pageOf(t.page)
  if (!ID.test(t.id)) throw new ScheduleError('Refresh the page and try again.', 400)
  await graph(t.id, t.place === 'instagram' ? { hide: t.hide } : { is_hidden: t.hide }, 'POST', p.token)
}

export async function markDone(id: string, done: boolean): Promise<void> {
  if (!ID.test(id)) throw new ScheduleError('Refresh the page and try again.', 400)
  const s = await load(true)
  if (done) s.done[id] = Date.now()
  else delete s.done[id]
  for (const [k, at] of Object.entries(s.done)) if (Date.now() - at > 120 * DAY) delete s.done[k]
  await saveFile(FILE, s)
}

export async function saveFacts(facts: string): Promise<void> {
  const s = await load(true)
  s.facts = facts.slice(0, 4000)
  await saveFile(FILE, s)
}
export const savedFacts = async () => (await load()).facts
