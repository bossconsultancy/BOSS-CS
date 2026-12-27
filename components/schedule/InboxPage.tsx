'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Draft, InboxState, Light, Thread } from '@/lib/schedule/inboxTypes'
import { ACCOUNT_COLOUR } from '@/lib/schedule/accounts'
import { ApiError, call, getKey } from './client'
import { Hub, KeyGate } from './Hub'

const LIGHT: Record<Light, { dot: string; text: string }> = {
  green: { dot: 'bg-emerald-500', text: 'Ready to send' },
  yellow: { dot: 'bg-amber-400', text: 'Check first' },
  red: { dot: 'bg-red-500', text: 'Needs a person' },
}
const DRAFTS = 'boss.inbox.drafts.v1'
const post = <T,>(body: unknown) => call<T>('/api/inbox', { method: 'POST', body: JSON.stringify(body) })
/** A draft belongs to the last message; a new message needs a new draft. */
const keyOf = (t: Thread) => `${t.id}:${t.at}`
const when = (at: number) => {
  const m = Math.round((Date.now() - at) / 60_000)
  if (m < 60) return `${Math.max(1, m)} min`
  if (m < 1440) return `${Math.round(m / 60)} h`
  return m < 10080 ? `${Math.round(m / 1440)} d` : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(at)
}
const saved = (): Record<string, Draft> => {
  try {
    return JSON.parse(localStorage.getItem(DRAFTS) || '{}')
  } catch {
    return {}
  }
}

export default function InboxPage() {
  const [state, setState] = useState<InboxState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [needKey, setNeedKey] = useState(false)
  const [view, setView] = useState<'open' | 'all'>('open')
  const [account, setAccount] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [writing, setWriting] = useState(false)
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [facts, setFacts] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const say = (m: string) => {
    setToast(m)
    setTimeout(() => setToast(''), 2600)
  }
  const keep = useCallback((list: Draft[], threads: Thread[]) => {
    setDrafts((old) => {
      const next = { ...old }
      for (const d of list) {
        const t = threads.find((x) => x.id === d.id)
        if (t) next[keyOf(t)] = d
      }
      try {
        localStorage.setItem(DRAFTS, JSON.stringify(Object.fromEntries(Object.entries(next).slice(-150))))
      } catch {}
      return next
    })
  }, [])

  const asked = useRef(new Set<string>())
  const draftFor = useCallback(
    async (threads: Thread[], change?: string) => {
      setWriting(true)
      threads.forEach((t) => asked.current.add(keyOf(t)))
      try {
        const r = await post<{ drafts: Draft[] }>({ action: 'draft', note: change, threads: threads.map((t) => ({ id: t.id, kind: t.kind, post: t.post?.text, lines: t.lines.map(({ me, text: x }) => ({ me, text: x })) })) })
        keep(r.drafts, threads)
        return r.drafts
      } catch (e) {
        setError(`The AI couldn’t write drafts: ${e instanceof Error ? e.message : 'try again'}`)
        return []
      } finally {
        setWriting(false)
      }
    },
    [keep]
  )

  const refresh = useCallback(async () => {
    try {
      const s = await call<InboxState>('/api/inbox')
      setState(s)
      setError(null)
      setNeedKey(false)
      const have = saved()
      const todo = s.threads.filter((t) => t.open && !t.late && !have[keyOf(t)] && !asked.current.has(keyOf(t))).slice(0, 15)
      if (todo.length) draftFor(todo)
    } catch (e) {
      if (e instanceof ApiError && e.needKey) setNeedKey(true)
      setError(e instanceof Error ? e.message : 'Couldn’t load the inbox')
    }
  }, [draftFor])

  useEffect(() => {
    setDrafts(saved())
    if (!getKey()) {
      setNeedKey(true)
      return
    }
    refresh()
    const t = setInterval(() => document.visibilityState === 'visible' && refresh(), 5 * 60_000)
    return () => clearInterval(t)
  }, [refresh])

  const threads = useMemo(() => (state?.threads || []).filter((t) => (view === 'all' || t.open) && (!account || t.account === account)), [state, view, account])
  const accounts = useMemo(() => [...new Set((state?.threads || []).map((t) => t.account))], [state])
  const current = state?.threads.find((t) => t.id === openId) || null
  const draft = current ? drafts[keyOf(current)] : undefined
  const waiting = (state?.threads || []).filter((t) => t.open).length

  // The draft fills the box, unless someone is already typing.
  const filled = useRef('')
  useEffect(() => {
    if (!current) return
    const k = keyOf(current)
    if (filled.current.split('|')[0] !== k) {
      setText(draft?.reply || '')
      setNote('')
    } else if (draft && !text) setText(draft.reply)
    filled.current = `${k}|`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, draft?.reply, current?.at])

  const change = (id: string, patch: (t: Thread) => Thread) => setState((s) => s && { ...s, threads: s.threads.map((t) => (t.id === id ? patch(t) : t)) })
  const next = (id: string) => {
    const i = threads.findIndex((t) => t.id === id)
    const n = threads.slice(i + 1).concat(threads.slice(0, i)).find((t) => t.open)
    setOpenId(n?.id ?? null)
  }

  async function act(name: string, t: Thread, body: Record<string, unknown>, after: () => void, done: string) {
    setBusy(name)
    try {
      await post({ action: name, id: t.id, kind: t.kind, place: t.place, page: t.page, to: t.to, ...body })
      after()
      say(done)
    } catch (e) {
      say(e instanceof Error ? e.message : 'That didn’t work')
    } finally {
      setBusy('')
    }
  }

  if (needKey)
    return (
      <Hub on="/inbox">
        <KeyGate error={error} />
      </Hub>
    )

  return (
    <Hub on="/inbox" actions={<button onClick={() => setFacts(state?.facts || '')} disabled={!state} className="rounded-lg border border-rule bg-white px-3 py-1.5 font-medium hover:bg-paper">Facts for replies</button>}>
      <div className="mx-auto max-w-[1240px] px-4 pb-16 pt-6 sm:px-8">
        {error && <div className="mb-4 rounded-xl bg-live/10 px-4 py-3 text-[14px] text-live">{error}</div>}
        {state?.problems.map((p) => (
          <div key={p} className="mb-3 rounded-xl bg-amber-50 px-4 py-2.5 text-[13.5px] text-amber-900">{p}</div>
        ))}
        <div className="mb-4 flex flex-wrap items-center gap-2 text-[14px]">
          {(['open', 'all'] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} aria-pressed={view === v} className={`rounded-full px-3.5 py-1.5 font-medium ${view === v ? 'bg-ink text-white' : 'text-ink2 hover:bg-white'}`}>
              {v === 'open' ? `To answer${state ? ` · ${waiting}` : ''}` : 'All'}
            </button>
          ))}
          {accounts.length > 1 && (
            <select value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Account" className="input w-auto py-1.5 text-[14px]">
              <option value="">All accounts</option>
              {accounts.map((a) => <option key={a}>{a}</option>)}
            </select>
          )}
          <button onClick={refresh} className="ml-auto text-[13.5px] text-muted hover:text-ink">{writing ? 'AI is writing drafts…' : '↻ Refresh'}</button>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,420px)_1fr]">
          <div className={`${current ? 'hidden lg:block' : ''} space-y-2`}>
            {!state && !error && <p className="text-muted">Loading messages…</p>}
            {state && !threads.length && <div className="rounded-2xl border border-dashed border-rule bg-white px-6 py-12 text-center text-ink2">{view === 'open' ? 'All answered.' : 'Nothing here yet.'}</div>}
            {threads.map((t) => {
              const d = drafts[keyOf(t)]
              const last = t.lines[t.lines.length - 1]
              return (
                <button key={t.id} onClick={() => setOpenId(t.id)} className={`block w-full rounded-2xl border bg-white p-3.5 text-left ${openId === t.id ? 'border-ink' : 'border-rule hover:border-ink/50'}`}>
                  <span className="flex items-center gap-2 text-[14px]">
                    {t.open && d && <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${LIGHT[d.light].dot}`} title={LIGHT[d.light].text} />}
                    <b className="truncate">{t.name}</b>
                    <span className="ml-auto shrink-0 text-[12.5px] text-muted">{when(t.at)}</span>
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[14px] text-ink2">{last.me ? 'You: ' : ''}{last.text}</span>
                  <span className="mt-1.5 flex items-center gap-1.5 text-[12px] text-muted">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: ACCOUNT_COLOUR[t.account] || '#2E6DA4' }} />
                    {t.place === 'instagram' ? 'Instagram' : 'Facebook'} {t.kind === 'message' ? 'message' : 'comment'} · {t.account}
                    {t.hidden && ' · hidden'}
                  </span>
                </button>
              )
            })}
          </div>

          <div className={current ? '' : 'hidden lg:block'}>
            {!current ? (
              state && threads.length > 0 && <div className="rounded-2xl border border-dashed border-rule px-6 py-20 text-center text-muted">Pick one to answer.</div>
            ) : (
              <section className="rounded-2xl border border-rule bg-white p-5 lg:sticky lg:top-20">
                <div className="flex items-start gap-3">
                  <button onClick={() => setOpenId(null)} className="btn-line h-8 w-8 shrink-0 p-0 lg:hidden" aria-label="Back">‹</button>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-display text-[18px] font-semibold">{current.name}</h2>
                    <p className="text-[13px] text-muted">{current.place === 'instagram' ? 'Instagram' : 'Facebook'} {current.kind === 'message' ? 'private message' : 'public comment'} to {current.account}</p>
                  </div>
                  {current.link && <a href={current.link} target="_blank" rel="noreferrer" className="shrink-0 text-[13px] text-muted underline hover:text-ink">Open in app</a>}
                </div>
                {current.post && (
                  <div className="mt-3 flex items-center gap-3 rounded-xl bg-paper p-2.5 text-[13px] text-ink2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {current.post.thumb && <img src={current.post.thumb} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} />}
                    <span className="line-clamp-2">{current.post.text || 'Your post'}</span>
                  </div>
                )}
                <div className="mt-4 max-h-[340px] space-y-2 overflow-y-auto">
                  {current.lines.map((l, i) => (
                    <div key={i} className={`flex ${l.me ? 'justify-end' : ''}`}>
                      <div className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[14.5px] ${l.me ? 'bg-ink text-white' : 'bg-paper'}`}>
                        {l.text}
                        <span className={`mt-0.5 block text-[11px] ${l.me ? 'text-white/60' : 'text-muted'}`}>{when(l.at)}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {current.late && !current.lines[current.lines.length - 1].me ? (
                  <p className="mt-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-[13.5px] text-amber-900">More than 24 hours old. Meta only allows an answer from its own app now. <a href={current.link} target="_blank" rel="noreferrer" className="font-semibold underline">Answer there</a></p>
                ) : (
                  <div className="mt-4 border-t border-rule pt-4">
                    {draft && (
                      <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
                        <span className={`h-2.5 w-2.5 rounded-full ${LIGHT[draft.light].dot}`} />
                        <b>{LIGHT[draft.light].text}</b>
                        {draft.why && <span className="text-muted">{draft.why}</span>}
                      </div>
                    )}
                    <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} className="input text-[15px]" aria-label="Your answer" placeholder={writing && !draft ? 'AI is writing a draft…' : 'Write your answer'} />
                    <div className="mt-2 flex gap-2">
                      <input value={note} onChange={(e) => setNote(e.target.value)} className="input flex-1 py-1.5 text-[13.5px]" placeholder="Ask AI for a change, e.g. shorter, in Tamil" onKeyDown={(e) => e.key === 'Enter' && note.trim() && !writing && draftFor([current], note).then((d) => d[0] && (setText(d[0].reply), setNote('')))} />
                      <button disabled={writing} onClick={() => draftFor([current], note).then((d) => d[0] && (setText(d[0].reply), setNote('')))} className="btn-line px-3.5 py-1.5 text-[13px]">{writing ? '…' : draft ? 'Rewrite' : 'Draft'}</button>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        disabled={!!busy || !text.trim()}
                        onClick={() => act('answer', current, { text }, () => { change(current.id, (t) => ({ ...t, open: false, lines: [...t.lines, { me: true, text: text.trim(), at: Date.now() }] })); next(current.id) }, 'Sent')}
                        className="btn-ink px-6 py-2"
                      >
                        {busy === 'answer' ? 'Sending…' : current.kind === 'message' ? 'Send' : 'Reply publicly'}
                      </button>
                      {current.open && <button disabled={!!busy} onClick={() => act('done', current, { done: true }, () => { change(current.id, (t) => ({ ...t, open: false, done: true })); next(current.id) }, 'Marked as done')} className="btn-line px-4 py-2 text-[13.5px]">No reply needed</button>}
                      {current.kind === 'comment' && (
                        <button disabled={!!busy} onClick={() => act('hide', current, { hide: !current.hidden }, () => change(current.id, (t) => ({ ...t, hidden: !t.hidden, open: false })), current.hidden ? 'Showing again' : 'Hidden from the public')} className="ml-auto text-[13px] text-muted hover:text-live">
                          {current.hidden ? 'Show comment' : 'Hide comment'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>

      {facts !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => e.target === e.currentTarget && setFacts(null)}>
          <div className="w-full max-w-lg rounded-[24px] bg-white p-6" role="dialog" aria-label="Facts for replies">
            <h2 className="font-display text-[20px] font-semibold">Facts for replies</h2>
            <p className="mt-1 text-[14px] text-muted">The AI only answers from these. Phone, address and services are already known.</p>
            <textarea autoFocus value={facts} onChange={(e) => setFacts(e.target.value)} rows={9} maxLength={4000} className="input mt-4 text-[14.5px]" placeholder={'Open Monday to Friday, 9 to 6\nFirst consultation: …\nParking: …\nBring to the first visit: …'} />
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setFacts(null)} className="btn-line px-4 py-2">Cancel</button>
              <button
                disabled={busy === 'facts'}
                onClick={async () => {
                  setBusy('facts')
                  try {
                    await post({ action: 'facts', facts })
                    setState((s) => s && { ...s, facts })
                    setFacts(null)
                    say('Saved')
                  } catch (e) {
                    say(e instanceof Error ? e.message : 'Couldn’t save')
                  } finally {
                    setBusy('')
                  }
                }}
                className="btn-ink px-5 py-2"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
      {toast && <div role="status" className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white shadow-xl">{toast}</div>}
    </Hub>
  )
}
