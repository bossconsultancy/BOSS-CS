'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AccountStatus, Platform, ScheduleItem, ScheduleState, Target } from '@/lib/schedule/types'
import { PLATFORM_NAME } from '@/lib/schedule/types'
import { action, ApiError, getKey, loadSchedule, runNow, saveToDevice, setKey, targetLabel } from './client'
import ScheduleSheet from './ScheduleSheet'

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

function dayKey(ms: number) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}
function dayTitle(ms: number) {
  const today = new Date()
  const d = new Date(ms)
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  return dayFmt.format(d)
}

const TONE: Record<string, string> = {
  wait: 'bg-paper text-ink2',
  busy: 'bg-amber-100 text-amber-900',
  ok: 'bg-emerald-100 text-emerald-900',
  bad: 'bg-red-100 text-red-800',
}

export default function Scheduler() {
  const [state, setState] = useState<ScheduleState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [needKey, setNeedKey] = useState(false)
  const [keyInput, setKeyInput] = useState('')
  const [sheet, setSheet] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)
  const [checking, setChecking] = useState(false)

  const notify = (m: string) => {
    setToast(m)
    setTimeout(() => setToast(null), 2600)
  }

  const refresh = useCallback(async () => {
    try {
      setState(await loadSchedule())
      setError(null)
      setNeedKey(false)
    } catch (e) {
      if (e instanceof ApiError && e.needKey) setNeedKey(true)
      setError(e instanceof Error ? e.message : 'Could not load the schedule')
    }
  }, [])

  // While this page is open it also acts as the timer: every minute it posts whatever is due.
  const tick = useCallback(async () => {
    if (!getKey()) return
    try {
      const r = await runNow()
      if (r.worked.length) await refresh()
    } catch {
      // the page still works; the outside timer carries on
    }
  }, [refresh])

  useEffect(() => {
    if (!getKey()) {
      setNeedKey(true)
      return
    }
    refresh().then(tick)
    const p = new URLSearchParams(window.location.search)
    if (p.get('connected')) notify(`${PLATFORM_NAME[p.get('connected') as Platform] || 'Account'} connected`)
    if (p.get('connectError')) setError(`Couldn’t connect: ${p.get('connectError')}`)
    if (p.get('connected') || p.get('connectError')) window.history.replaceState(null, '', '/schedule')
    const t = setInterval(tick, 60_000)
    return () => clearInterval(t)
  }, [refresh, tick])

  async function checkNow() {
    setChecking(true)
    try {
      const r = await runNow()
      await refresh()
      notify(r.worked.length ? `Worked on ${r.worked.length} post${r.worked.length > 1 ? 's' : ''}` : 'Nothing is due right now')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check failed')
    } finally {
      setChecking(false)
    }
  }

  async function doAction(body: Record<string, unknown>, done?: string) {
    try {
      await action(body)
      await refresh()
      if (done) notify(done)
    } catch (e) {
      notify(e instanceof Error ? e.message : 'That didn’t work')
    }
  }

  const items = state?.items || []
  const now = Date.now()
  const ready = items.filter((it) => it.targets.phone && it.targets.phone.state !== 'done' && it.when <= now + 15 * 60_000)
  const upcoming = items.filter((it) => !isPast(it, now))
  const past = items.filter((it) => isPast(it, now)).sort((a, b) => b.when - a.when)
  const groups = useMemo(() => group(upcoming), [upcoming])

  if (needKey)
    return (
      <Frame>
        <div className="mx-auto mt-16 max-w-md rounded-[24px] border border-rule bg-white p-7">
          <h1 className="font-display text-[24px] font-semibold">Scheduler password</h1>
          <p className="mt-1 text-[15px] text-muted">Posting to the BOSS accounts has its own password (SCHEDULE_PASSWORD in Vercel). This computer remembers it.</p>
          <form
            className="mt-5 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setKey(keyInput.trim())
              window.location.reload()
            }}
          >
            <input type="password" autoFocus className="input" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} />
            <button className="btn-ink" disabled={!keyInput.trim()}>Open</button>
          </form>
          {error && error !== 'Wrong scheduler password.' && <p className="mt-3 text-[14px] text-live">{error}</p>}
        </div>
      </Frame>
    )

  return (
    <Frame onNew={() => setSheet(true)} onCheck={checkNow} checking={checking}>
      <div className="mx-auto max-w-[1100px] px-4 pb-24 pt-8 sm:px-8">
        {error && <div className="mb-5 rounded-xl bg-live/10 px-4 py-3 text-[14px] text-live">{error}</div>}

        {state && <Accounts accounts={state.accounts} />}

        {ready.length > 0 && (
          <section className="mt-8">
            <h2 className="font-display text-[22px] font-semibold">Ready to post from your phone</h2>
            <p className="text-[14px] text-muted">Open this page on your phone. Save the files, copy the caption, post in the Instagram app (turn on Share to Facebook), then tick it off.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {ready.map((it) => (
                <div key={it.id} className="flex gap-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
                  <Thumb item={it} />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold leading-snug">{it.title}</div>
                    <div className="text-[13px] text-muted">{timeFmt.format(it.when)}</div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button className="btn-ink px-3.5 py-1.5 text-[13px]" onClick={() => saveToDevice(it.media, it.title.replace(/[^\w]+/g, '_').slice(0, 30) || 'BOSS')}>
                        Save {it.media.some((m) => m.type === 'video') ? 'video' : it.media.length > 1 ? 'photos' : 'photo'}
                      </button>
                      <button className="btn-line px-3.5 py-1.5 text-[13px]" onClick={() => copy(it.caption).then((ok) => notify(ok ? 'Caption copied' : 'Couldn’t copy'))}>
                        Copy caption
                      </button>
                      <button className="btn-line px-3.5 py-1.5 text-[13px]" onClick={() => doAction({ action: 'phoneDone', id: it.id }, 'Marked as posted')}>
                        ✓ Posted
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="mt-10">
          <h2 className="font-display text-[22px] font-semibold">Coming up</h2>
          {!state ? (
            <p className="mt-4 text-muted">Loading…</p>
          ) : upcoming.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-rule bg-white px-6 py-12 text-center">
              <p className="text-[16px] text-ink2">Nothing scheduled yet.</p>
              <p className="mt-1 text-[14px] text-muted">Press Schedule on any finished post in Social media posts, or upload a reel here.</p>
              <button className="btn-ink mt-5" onClick={() => setSheet(true)}>+ New scheduled post</button>
            </div>
          ) : (
            groups.map(([k, list]) => (
              <div key={k} className="mt-6">
                <div className="meta text-muted">{dayTitle(list[0].when)}</div>
                <div className="mt-2 grid gap-3">
                  {list.map((it) => (
                    <Row key={it.id} item={it} onAction={doAction} notify={notify} />
                  ))}
                </div>
              </div>
            ))
          )}
        </section>

        {past.length > 0 && (
          <section className="mt-12">
            <button className="font-display text-[18px] font-semibold text-ink2 hover:text-ink" onClick={() => setShowPast((v) => !v)}>
              {showPast ? '▾' : '▸'} Already posted ({past.length})
            </button>
            {showPast && (
              <div className="mt-3 grid gap-3">
                {past.map((it) => (
                  <Row key={it.id} item={it} onAction={doAction} notify={notify} />
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {sheet && <ScheduleSheet onClose={() => setSheet(false)} onDone={() => refresh().then(() => notify('Scheduled'))} />}
      {toast && <div className="fixed bottom-6 left-1/2 z-[80] -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white shadow-xl">{toast}</div>}
    </Frame>
  )
}

function isPast(it: ScheduleItem, now: number) {
  if (it.when > now) return false
  return Object.entries(it.targets).every(([, t]) => t && (t.state === 'done' || t.state === 'sent'))
}

function group(list: ScheduleItem[]): [string, ScheduleItem[]][] {
  const m = new Map<string, ScheduleItem[]>()
  for (const it of [...list].sort((a, b) => a.when - b.when)) {
    const k = dayKey(it.when)
    m.set(k, [...(m.get(k) || []), it])
  }
  return [...m.entries()]
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function Thumb({ item }: { item: ScheduleItem }) {
  const video = item.media.some((m) => m.type === 'video')
  return (
    <div className="relative h-[104px] w-[78px] shrink-0 overflow-hidden rounded-lg bg-paper ring-1 ring-rule">
      {item.thumb && /* eslint-disable-next-line @next/next/no-img-element */ <img src={item.thumb} alt="" className="h-full w-full object-cover" />}
      {video && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] font-semibold text-white">VIDEO</span>}
      {!video && item.media.length > 1 && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] font-semibold text-white">{item.media.length} slides</span>}
    </div>
  )
}

function Row({ item, onAction, notify }: { item: ScheduleItem; onAction: (b: Record<string, unknown>, done?: string) => Promise<void>; notify: (m: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [caption, setCaption] = useState(item.caption)
  const [when, setWhen] = useState('')
  const started = Object.entries(item.targets).some(([p, t]) => p !== 'phone' && t && t.state !== 'waiting')

  function openEdit() {
    const d = new Date(item.when)
    const p = (n: number) => String(n).padStart(2, '0')
    setWhen(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`)
    setCaption(item.caption)
    setEditing(true)
  }

  return (
    <div className="flex gap-4 rounded-2xl border border-rule bg-white p-4">
      <Thumb item={item} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="font-semibold leading-snug">{item.title}</div>
          <div className="text-[14px] font-semibold text-ink2">{timeFmt.format(item.when)}</div>
        </div>
        {!editing && <p className="mt-1 line-clamp-2 text-[13.5px] text-muted">{item.caption || 'No caption'}</p>}

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {(Object.entries(item.targets) as [Platform, Target][]).map(([p, t]) => {
            const l = targetLabel(p, t, item.when)
            return (
              <span key={p} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ${TONE[l.tone]}`} title={t.error || ''}>
                {PLATFORM_NAME[p]}
                {p === 'instagram' && t.as && t.as !== 'post' ? ` ${t.as}` : ''} · {l.text}
                {t.link && (
                  <a href={t.link} target="_blank" rel="noreferrer" className="underline">
                    open
                  </a>
                )}
                {t.state === 'failed' && (
                  <button className="underline" onClick={() => onAction({ action: 'retry', id: item.id, platform: p }, 'Will try again')}>
                    try again
                  </button>
                )}
              </span>
            )
          })}
        </div>
        {Object.values(item.targets).map((t, i) => t?.state === 'failed' && t.error ? <p key={i} className="mt-1.5 text-[12.5px] text-red-700">{t.error}</p> : null)}

        {editing ? (
          <div className="mt-3 grid gap-2">
            <input type="datetime-local" className="input" value={when} onChange={(e) => setWhen(e.target.value)} />
            <textarea className="input min-h-[100px]" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={2200} />
            <div className="flex gap-2">
              <button
                className="btn-ink px-4 py-1.5 text-[13px]"
                onClick={async () => {
                  await onAction({ action: 'update', id: item.id, when: new Date(when).getTime(), caption }, 'Saved')
                  setEditing(false)
                }}
              >
                Save
              </button>
              <button className="btn-line px-4 py-1.5 text-[13px]" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-medium text-ink2">
            {!started && <button className="hover:text-ink" onClick={openEdit}>Change time or caption</button>}
            <button className="hover:text-ink" onClick={() => copy(item.caption).then((ok) => notify(ok ? 'Caption copied' : 'Couldn’t copy'))}>Copy caption</button>
            <button className="hover:text-ink" onClick={() => saveToDevice(item.media, item.title.replace(/[^\w]+/g, '_').slice(0, 30) || 'BOSS')}>Save files</button>
            <button
              className="ml-auto text-red-700 hover:text-red-900"
              onClick={() => {
                const yt = item.targets.youtube?.state === 'sent'
                if (confirm(yt ? 'Remove from the calendar? It’s already uploaded to YouTube, so delete it in YouTube Studio too.' : 'Remove this post from the calendar? Anything already posted stays posted.')) onAction({ action: 'delete', id: item.id }, 'Removed')
              }}
            >
              Remove
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function Accounts({ accounts }: { accounts: ScheduleState['accounts'] }) {
  const list: [Exclude<Platform, 'phone'>, AccountStatus][] = [
    ['instagram', accounts.instagram],
    ['youtube', accounts.youtube],
    ['tiktok', accounts.tiktok],
  ]
  return (
    <section className="grid gap-3 sm:grid-cols-3">
      {list.map(([p, a]) => (
        <div key={p} className="rounded-2xl border border-rule bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold">{PLATFORM_NAME[p]}</div>
            <span className={`h-2.5 w-2.5 rounded-full ${a.ready ? 'bg-emerald-500' : 'bg-amber-400'}`} />
          </div>
          <div className="mt-1 text-[13.5px] text-muted">
            {a.ready ? a.name : a.missing?.length ? `Needs setup in Vercel: ${a.missing.join(', ')}` : a.problem || 'Not connected'}
          </div>
          {p !== 'instagram' && !a.missing?.length && (
            <a href={`/api/schedule/connect/${p}?key=${encodeURIComponent(getKey())}`} className="btn-line mt-3 px-3.5 py-1.5 text-[13px]">
              {a.ready ? 'Reconnect' : `Connect ${p === 'youtube' ? 'YouTube' : 'TikTok'}`}
            </a>
          )}
        </div>
      ))}
    </section>
  )
}

function Frame({ children, onNew, onCheck, checking }: { children: React.ReactNode; onNew?: () => void; onCheck?: () => void; checking?: boolean }) {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="sticky top-0 z-30 border-b border-rule bg-white">
        <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 sm:px-6">
          <a href="/" className="flex items-center gap-2.5 font-display text-[15px] font-semibold">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/boss-horizontal-navy.svg" alt="BOSS" className="h-7 w-auto" />
            <span className="border-l border-rule pl-2.5">Scheduler</span>
          </a>
          <div className="ml-auto flex items-center gap-2 text-[13.5px]">
            {onCheck && (
              <button onClick={onCheck} disabled={checking} className="rounded-lg border border-rule bg-white px-3 py-1.5 font-medium hover:bg-paper">
                {checking ? 'Checking…' : 'Post what’s due now'}
              </button>
            )}
            {onNew && (
              <button onClick={onNew} className="rounded-lg bg-ink px-3 py-1.5 font-semibold text-white hover:bg-black">
                + New
              </button>
            )}
            <a href="/social" className="rounded-lg border border-rule bg-white px-3 py-1.5 font-medium hover:bg-paper">Social posts</a>
            <a href="/" className="rounded-lg border border-rule bg-white px-3 py-1.5 font-medium hover:bg-paper">⌂ Home</a>
          </div>
        </div>
      </header>
      {children}
    </div>
  )
}
