'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AccountStatus, Platform, ScheduleItem, ScheduleState, Target } from '@/lib/schedule/types'
import { PLATFORM_NAME } from '@/lib/schedule/types'
import { action, ApiError, getKey, loadHistory, loadSchedule, runNow, saveToDevice, targetLabel } from './client'
import ScheduleSheet from './ScheduleSheet'
import MonthView from './MonthView'
import Progress from './Progress'
import { Hub, KeyGate } from './Hub'

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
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
  const [sheet, setSheet] = useState<{ when?: number; from?: ScheduleItem } | null>(null)
  const [view, setView] = useState<'month' | 'list'>('month')
  const [openId, setOpenId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)
  const [checking, setChecking] = useState(false)

  const notify = (m: string) => {
    setToast(m)
    setTimeout(() => setToast(null), 2600)
  }

  const latest = useRef<ScheduleItem[]>([])
  const refresh = useCallback(async () => {
    try {
      const next = await loadSchedule()
      latest.current = next.items
      setState(next)
      setError(null)
      setNeedKey(false)
    } catch (e) {
      if (e instanceof ApiError && e.needKey) setNeedKey(true)
      setError(e instanceof Error ? e.message : 'Could not load the schedule')
    }
  }, [])

  // While this page is open it also acts as the timer: it posts what's due without waiting for the
  // 15-minute one. It only asks the server when something is due, because every check counts
  // against the free storage limit (10,000 reads a month for the whole site).
  const running = useRef(false)
  const watched = useRef(new Set<string>())
  const [hidden, setHidden] = useState(new Set<string>())
  const tick = useCallback(async () => {
    if (!getKey() || !latest.current.some((it) => needsTimer(it, Date.now()))) return
    if (running.current) return
    running.current = true
    // A reel takes minutes: show "Posting now…" as soon as it starts, then keep the screen up to date.
    const early = setTimeout(refresh, 4000)
    const often = setInterval(refresh, 8000)
    try {
      await runNow()
      await refresh()
    } catch (e) {
      setError(`Posting didn’t start: ${e instanceof Error ? e.message : 'no answer from the site'}`)
    } finally {
      clearTimeout(early)
      clearInterval(often)
      running.current = false
    }
  }, [refresh])

  useEffect(() => {
    if (!getKey()) {
      setNeedKey(true)
      return
    }
    refresh().then(tick)
    // Small screens start on the list; a month grid is too tight there.
    if (window.innerWidth < 760) setView('list')
    const p = new URLSearchParams(window.location.search)
    if (p.get('connected')) notify(`${PLATFORM_NAME[p.get('connected') as Platform] || 'Account'} connected`)
    if (p.get('connectError')) setError(`Couldn’t connect: ${p.get('connectError')}`)
    if (p.get('connected') || p.get('connectError')) window.history.replaceState(null, '', '/schedule')
    const t = setInterval(tick, 60_000)
    return () => clearInterval(t)
  }, [refresh, tick])

  useEffect(() => {
    if (!openId) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpenId(null)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [openId])

  async function checkNow() {
    setChecking(true)
    const often = setInterval(refresh, 6000)
    try {
      const r = await runNow()
      await refresh()
      notify(r.worked.length ? `Worked on ${r.worked.length} post${r.worked.length > 1 ? 's' : ''}` : 'Nothing is due right now')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check failed')
    } finally {
      clearInterval(often)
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

  const duplicate = (it: ScheduleItem) => {
    setOpenId(null)
    setSheet({ from: it })
  }

  // Posts already on Instagram, fetched for the days on screen.
  const [history, setHistory] = useState<Map<string, ScheduleItem>>(new Map())
  const [reading, setReading] = useState(0)
  const asked = useRef(new Set<string>())
  const [oldest, setOldest] = useState(0)
  const fill = useCallback((from: number, to: number) => {
    const k = `${from}-${to}`
    if (from > Date.now() || asked.current.has(k)) return
    asked.current.add(k)
    setReading((n) => n + 1)
    loadHistory(from, to)
      .then((r) => {
        setHistory((old) => new Map([...old, ...r.items.map((it): [string, ScheduleItem] => [it.id, it])]))
        if (r.missing.length) {
          asked.current.delete(k)
          setError(`Instagram didn’t answer for ${r.missing.map((n) => `@${n}`).join(', ')}, so some past posts are missing.`)
        }
      })
      .catch((e) => {
        asked.current.delete(k)
        setError(`Past posts didn’t load: ${e instanceof Error ? e.message : 'Instagram didn’t answer'}`)
      })
      .finally(() => setReading((n) => n - 1))
  }, [])
  const older = useCallback(() => {
    const to = oldest || Date.now()
    setOldest(to - 60 * 86_400_000)
    fill(to - 60 * 86_400_000, to)
  }, [oldest, fill])
  const loaded = Boolean(state)
  useEffect(() => {
    if (view === 'list' && loaded && !oldest) older()
  }, [view, loaded, oldest, older])

  const saved = state?.items
  const items = useMemo(() => {
    const own = new Set((saved || []).map((it) => it.targets.instagram?.remoteId).filter(Boolean))
    return [...(saved || []), ...[...history.values()].filter((it) => !own.has(it.targets.instagram?.remoteId))]
  }, [saved, history])
  const open = items.find((it) => it.id === openId)
  const now = Date.now()
  // Posts on their way out, and the ones that finished while this page was open.
  const active = items.filter((it) => (needsTimer(it, now) ? watched.current.add(it.id) && true : watched.current.has(it.id) && !hidden.has(it.id)))
  const ready = items.filter((it) => !it.draft && it.targets.phone && it.targets.phone.state !== 'done' && it.when <= now + 15 * 60_000)
  const upcoming = items.filter((it) => !isPast(it, now))
  const past = items.filter((it) => isPast(it, now)).sort((a, b) => b.when - a.when)
  const groups = useMemo(() => group(upcoming), [upcoming])

  if (needKey)
    return (
      <Hub on="/schedule">
        <KeyGate error={error} />
      </Hub>
    )

  return (
    <Hub
      on="/schedule"
      actions={
        <>
          <button onClick={checkNow} disabled={checking} className="hidden rounded-lg border border-rule bg-white px-3 py-1.5 font-medium hover:bg-paper md:block">
            {checking ? 'Checking…' : 'Post what’s due now'}
          </button>
          <button onClick={() => setSheet({})} className="whitespace-nowrap rounded-lg bg-ink px-3 py-1.5 font-semibold text-white hover:bg-black">+ New</button>
        </>
      }
    >
      <div className="mx-auto max-w-[1240px] px-4 pb-24 pt-8 sm:px-8">
        {error && <div className="mb-5 rounded-xl bg-live/10 px-4 py-3 text-[14px] text-live">{error}</div>}

        {state && <Accounts accounts={state.accounts} />}

        {active.map((it) => {
          const going = needsTimer(it, now)
          const video = it.hasVideo ?? it.media.some((m) => m.type === 'video')
          return (
            <section key={it.id} className="mt-5 rounded-2xl border border-rule bg-white p-4 shadow-[0_10px_28px_rgba(38,57,74,0.08)] sm:p-5">
              <div className="flex gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {it.thumb && <img src={it.thumb} alt="" className="h-[84px] w-[63px] shrink-0 rounded-lg object-cover" />}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="truncate font-display text-[17px] font-semibold">
                      {going ? 'Posting' : Object.values(it.targets).some((t) => t?.state === 'failed') ? 'Needs a look' : 'Posted'}{it.accountName && ` on @${it.accountName}`}: {it.title}
                    </h2>
                    {!going && (
                      <button onClick={() => setHidden((h) => new Set(h).add(it.id))} aria-label="Hide" className="-mr-1 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-paper">
                        ✕
                      </button>
                    )}
                  </div>
                  {going && <p className="mb-3 text-[13px] text-muted">Keep this page open. {video ? 'A video can take a few minutes.' : 'This takes about a minute.'}</p>}
                  <div className={going ? '' : 'mt-3'}>
                    <Progress item={it} />
                  </div>
                  {!going && Object.values(it.targets).some((t) => t?.state === 'failed') && (
                    <button onClick={() => setOpenId(it.id)} className="btn-line mt-3 px-3.5 py-1.5 text-[13px]">Fix or try again</button>
                  )}
                </div>
              </div>
            </section>
          )
        })}

        {ready.length > 0 && (
          <section className="mt-8">
            <h2 className="font-display text-[22px] font-semibold">Ready to post from your phone</h2>
            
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

        <section className="relative mt-6">
          <div className={`mb-3 flex justify-end ${view === 'month' ? 'min-[560px]:absolute min-[560px]:right-0 min-[560px]:top-0' : ''} gap-1 text-[13.5px] font-medium`}>
            {(['month', 'list'] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} aria-pressed={view === v} className={`rounded-full px-3.5 py-1.5 ${view === v ? 'bg-ink text-white' : 'text-ink2 hover:bg-white'}`}>
                {v === 'month' ? 'Month' : 'List'}
              </button>
            ))}
          </div>
          {view === 'month' && state ? (
            <MonthView
              items={items}
              onOpen={setOpenId}
              onRange={fill}
              onNew={(when) => setSheet({ when })}
              onMove={(it, when) => {
                if (when < Date.now()) return notify('That time has passed')
                doAction({ action: 'update', id: it.id, when }, `Moved to ${dayTitle(when)}`)
              }}
            />
          ) : !state ? (
            <p className="mt-4 text-muted">Loading…</p>
          ) : upcoming.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-rule bg-white px-6 py-12 text-center">
              <p className="text-[16px] text-ink2">Nothing scheduled yet.</p>
              <button className="btn-ink mt-5" onClick={() => setSheet({})}>+ New post</button>
            </div>
          ) : (
            groups.map(([k, list]) => (
              <div key={k} className="mt-6">
                <div className="meta text-muted">{dayTitle(list[0].when)}</div>
                <div className="mt-2 grid gap-3">
                  {list.map((it) => (
                    <Row key={it.id} item={it} onAction={doAction} notify={notify} onDuplicate={duplicate} />
                  ))}
                </div>
              </div>
            ))
          )}
        </section>

        {view === 'list' && past.length > 0 && (
          <section className="mt-12">
            <button className="font-display text-[18px] font-semibold text-ink2 hover:text-ink" onClick={() => setShowPast((v) => !v)}>
              {showPast ? '▾' : '▸'} Already posted ({past.length})
            </button>
            {showPast && (
              <div className="mt-3 grid gap-3">
                {past.map((it) => (
                  <Row key={it.id} item={it} dated onAction={doAction} notify={notify} onDuplicate={duplicate} />
                ))}
                <button onClick={older} disabled={reading > 0} className="btn-line mx-auto px-5 py-2 text-[13.5px]">{reading > 0 ? 'Loading…' : 'Show older'}</button>
              </div>
            )}
          </section>
        )}
      </div>

      {sheet && <ScheduleSheet start={sheet} accounts={state?.accounts.instagram.accounts} connected={{ youtube: state?.accounts.youtube.ready, tiktok: state?.accounts.tiktok.ready, inbox: state?.accounts.tiktok.via !== 'zernio' }} onClose={() => setSheet(null)} onDone={async (it) => {
            const now = !it.draft && it.when <= Date.now() + 1000
            await refresh()
            notify(it.draft ? 'Draft saved' : now ? 'Posting now. Keep this page open.' : 'Scheduled')
            if (now) {
              latest.current = [...latest.current, it]
              tick()
            }
          }}
        />}
      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={() => setOpenId(null)}>
          <div role="dialog" aria-label={open.title} className="max-h-[90vh] w-full max-w-[620px] overflow-y-auto rounded-2xl bg-white p-2 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pl-4 pr-1 pt-1">
              <span className="meta text-muted">{dayTitle(open.when)}</span>
              <button autoFocus onClick={() => setOpenId(null)} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-paper" aria-label="Close">✕</button>
            </div>
            <Row key={open.id} item={open} onAction={doAction} notify={notify} onDuplicate={duplicate} plain />
          </div>
        </div>
      )}
      {toast && <div className="fixed bottom-6 left-1/2 z-[80] -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white shadow-xl">{toast}</div>}
    </Hub>
  )
}

/** Something here is waiting to go out right now (or part-way through). */
function needsTimer(it: ScheduleItem, now: number) {
  if (it.draft || it.when > now) return false
  const ig = it.targets.instagram
  return (Object.entries(it.targets) as [Platform, Target][]).some(([p, t]) => p !== 'phone' && (t.state === 'waiting' || t.state === 'working') && !(p === 'facebook' && ig?.state === 'failed'))
}

function isPast(it: ScheduleItem, now: number) {
  if (it.draft || it.when > now) return false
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
  const video = item.hasVideo ?? item.media.some((m) => m.type === 'video')
  const count = item.count ?? item.media.length
  return (
    <div className="relative h-[104px] w-[78px] shrink-0 overflow-hidden rounded-lg bg-paper ring-1 ring-rule">
      {item.thumb && /* eslint-disable-next-line @next/next/no-img-element */ <img src={item.thumb} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} className="h-full w-full object-cover" />}
      {video && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] font-semibold text-white">VIDEO</span>}
      {!video && count > 1 && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] font-semibold text-white">{count} slides</span>}
    </div>
  )
}

function Row({ item, onAction, notify, onDuplicate, plain, dated }: { plain?: boolean; /** Not under a day heading: say the date too. */ dated?: boolean; onDuplicate: (it: ScheduleItem) => void; item: ScheduleItem; onAction: (b: Record<string, unknown>, done?: string) => Promise<void>; notify: (m: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [caption, setCaption] = useState(item.caption)
  const [when, setWhen] = useState('')
  const started = Object.entries(item.targets).some(([p, t]) => p !== 'phone' && t && t.state !== 'waiting' && t.state !== 'failed')

  function openEdit() {
    const d = new Date(item.when)
    const p = (n: number) => String(n).padStart(2, '0')
    setWhen(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`)
    setCaption(item.caption)
    setEditing(true)
  }

  return (
    <div className={`flex gap-4 bg-white p-4 ${plain ? '' : `rounded-2xl border border-rule ${item.draft ? 'border-dashed !border-amber-400' : ''}`}`}>
      <Thumb item={item} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="font-semibold leading-snug">{item.title}</div>
          <div className="text-[14px] font-semibold text-ink2">{(dated ? dateFmt : timeFmt).format(item.when)}</div>
        </div>
        {item.accountName && <div className="mt-0.5 text-[13px] font-semibold text-ink2">@{item.accountName}</div>}
        {!editing && <p className={`mt-1 ${plain ? 'whitespace-pre-line max-h-[220px] overflow-y-auto' : 'line-clamp-2'} text-[13.5px] text-muted`}>{item.caption || 'No caption'}</p>}

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {(Object.entries(item.targets) as [Platform, Target][]).map(([p, t]) => {
            const l = targetLabel(p, t, item.when, item)
            return (
              <span key={p} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ${TONE[l.tone]}`} title={t.error || ''}>
                {PLATFORM_NAME[p]}
                {(p === 'instagram' || p === 'facebook') && t.as && t.as !== 'post' ? ` ${t.as}` : ''} · {l.text}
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

        {Object.values(item.targets).map((t, i) => (t?.note ? <p key={`n${i}`} className="mt-1.5 text-[12.5px] text-amber-800">{t.note}</p> : null))}
        {item.options && item.targets.instagram?.state === 'failed' && (
          <button className="mt-1.5 text-[12.5px] font-semibold text-ink2 underline" onClick={() => onAction({ action: 'retry', id: item.id, platform: 'instagram', plain: true }, 'Will try without the extras')}>
            Try again without tags and extras
          </button>
        )}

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
            {item.draft && (
              <button className="btn-ink w-full px-4 py-2 text-[14px] sm:w-auto" onClick={() => (item.when < Date.now() ? (notify('Its time has passed. Pick a new time.'), openEdit()) : onAction({ action: 'approve', id: item.id }, 'Approved'))}>
                ✓ Approve
              </button>
            )}
            {!started && <button className="hover:text-ink" onClick={openEdit}>Edit</button>}
            <button className="hover:text-ink" onClick={() => onDuplicate(item)}>Duplicate</button>
            <button className="hover:text-ink" onClick={() => copy(item.caption).then((ok) => notify(ok ? 'Caption copied' : 'Couldn’t copy'))}>Copy caption</button>
            {item.media.length > 0 && <button className="hover:text-ink" onClick={() => saveToDevice(item.media, item.title.replace(/[^\w]+/g, '_').slice(0, 30) || 'BOSS')}>Save files</button>}
            {!item.history && <button
              className="ml-auto text-red-700 hover:text-red-900"
              onClick={() => {
                const yt = item.targets.youtube?.state === 'sent'
                if (confirm(yt ? 'Remove from the calendar? It’s already uploaded to YouTube, so delete it in YouTube Studio too.' : 'Remove this post from the calendar? Anything already posted stays posted.')) onAction({ action: 'delete', id: item.id }, 'Removed')
              }}
            >
              Remove
            </button>}
          </div>
        )}
      </div>
    </div>
  )
}

function Accounts({ accounts }: { accounts: ScheduleState['accounts'] }) {
  const [info, setInfo] = useState<Exclude<Platform, 'phone'> | null>(null)
  const list = (['instagram', 'facebook', 'youtube', 'tiktok'] as const).map((p) => [p, accounts[p]] as [Exclude<Platform, 'phone'>, AccountStatus])
  const a = info ? accounts[info] : null
  const signIn = (info === 'youtube' || info === 'tiktok') && a?.via !== 'zernio'
  return (
    <section>
      <div className="flex flex-wrap gap-2">
        {list.map(([p, x]) => (
          <button key={p} onClick={() => setInfo(info === p ? null : p)} aria-expanded={info === p} className={`chip ${info === p ? '!border-ink' : ''}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${x.ready ? 'bg-emerald-500' : 'bg-amber-400'}`} />
            {PLATFORM_NAME[p]}
            {!x.ready && <span className="font-normal text-muted">not connected</span>}
          </button>
        ))}
      </div>
      {info && a && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-rule bg-white px-4 py-3 text-[14px] text-ink2">
          <span className="min-w-0 flex-1 break-words">{a.ready ? a.name : a.missing?.length ? `Add in Vercel: ${a.missing.join(', ')}` : a.problem || 'Not connected'}</span>
          {a.via === 'zernio' && !a.ready && !a.missing?.length && (
            <a href="https://zernio.com/dashboard" target="_blank" rel="noreferrer" className="btn-line px-3.5 py-1.5 text-[13px]">
              Open Zernio
            </a>
          )}
          {signIn && !a.missing?.length && (
            <a href={`/api/schedule/connect/${info}?key=${encodeURIComponent(getKey())}`} className="btn-line px-3.5 py-1.5 text-[13px]">
              {a.ready ? 'Reconnect' : 'Connect'}
            </a>
          )}
        </div>
      )}
    </section>
  )
}
