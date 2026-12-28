'use client'

import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { Platform, ScheduleItem } from '@/lib/schedule/types'
import { PLATFORM_NAME } from '@/lib/schedule/types'
import { ACCOUNT_COLOUR } from '@/lib/schedule/accounts'

const monthFmt = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const fullFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const TAG: Record<Platform, [string, string]> = {
  instagram: ['IG', 'bg-[#c13584]'],
  facebook: ['FB', 'bg-[#1877f2]'],
  youtube: ['YT', 'bg-[#d00]'],
  tiktok: ['TT', 'bg-black'],
  phone: ['Phone', 'bg-muted'],
}
const SHOW = 3

const keyOf = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

function look(it: ScheduleItem): { name: string; cls: string; dot: string } {
  const states = Object.values(it.targets).map((t) => t?.state)
  if (it.draft) return { name: 'Draft, needs approval', cls: 'border-dashed border-amber-400 bg-amber-50', dot: 'bg-amber-400' }
  if (states.includes('failed')) return { name: 'Failed', cls: 'border-red-300 bg-red-50', dot: 'bg-red-600' }
  if (states.every((s) => s === 'done' || s === 'sent')) return { name: 'Posted', cls: 'border-emerald-200 bg-emerald-50', dot: 'bg-emerald-500' }
  return { name: 'Scheduled', cls: 'border-rule bg-white', dot: 'bg-ink' }
}

/** Month calendar: click a post to open it, + to add one that day, drag a post to another day. */
export default function MonthView({ items, onOpen, onNew, onMove, onRange }: { /** Called with the days on screen, to fetch what was posted then. */ onRange?: (from: number, to: number) => void; items: ScheduleItem[]; onOpen: (id: string) => void; onNew: (when: number) => void; onMove: (it: ScheduleItem, when: number) => void }) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [over, setOver] = useState<string | null>(null)
  const [full, setFull] = useState<string | null>(null)

  const days = useMemo(() => {
    const y = month.getFullYear()
    const m = month.getMonth()
    const lead = month.getDay()
    const cells = Math.ceil((lead + new Date(y, m + 1, 0).getDate()) / 7) * 7
    return Array.from({ length: cells }, (_, i) => new Date(y, m, 1 - lead + i))
  }, [month])

  useEffect(() => {
    const end = days[days.length - 1]
    onRange?.(days[0].getTime(), new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1).getTime())
  }, [days, onRange])

  const byDay = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>()
    for (const it of [...items].sort((a, b) => a.when - b.when)) {
      const k = keyOf(new Date(it.when))
      map.set(k, [...(map.get(k) || []), it])
    }
    return map
  }, [items])

  const today = new Date()
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const go = (n: number) => setMonth((d) => new Date(d.getFullYear(), d.getMonth() + n, 1))
  const movable = (it: ScheduleItem) => Object.entries(it.targets).every(([p, t]) => p === 'phone' || t?.state === 'waiting')

  function newOn(d: Date) {
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 19, 0).getTime()
    // Today after 7 pm: the next full hour instead of a time that already passed.
    onNew(at > Date.now() ? at : Math.ceil((Date.now() + 60_000) / 3_600_000) * 3_600_000)
  }

  return (
    <div>
      <div className="mb-3 flex items-center gap-1.5">
        <h1 className="mr-2 font-display text-[24px] font-semibold">{monthFmt.format(month)}</h1>
        <button onClick={() => go(-1)} aria-label="Previous month" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white"><ChevronLeft size={20} /></button>
        <button onClick={() => go(1)} aria-label="Next month" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white"><ChevronRight size={20} /></button>
        {(month.getMonth() !== today.getMonth() || month.getFullYear() !== today.getFullYear()) && (
          <button onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))} className="chip">Today</button>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-rule bg-white">
        <div className="grid grid-cols-7 border-b border-rule">
          {DAYS.map((d) => (
            <div key={d} className="px-2.5 py-2 text-[12.5px] font-semibold text-muted">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-px bg-rule">
          {days.map((d) => {
            const k = keyOf(d)
            const list = byDay.get(k) || []
            const past = d.getTime() < startOfToday
            const outside = d.getMonth() !== month.getMonth()
            const isToday = k === keyOf(today)
            const shown = full === k ? list : list.slice(0, SHOW)
            return (
              <div
                key={k}
                className={`group min-h-[116px] min-w-0 p-1.5 ${over === k ? 'bg-blue-50' : outside || past ? 'bg-[#f7f9fa]' : 'bg-white'}`}
                onDragOver={(e) => {
                  if (past) return
                  e.preventDefault()
                  setOver(k)
                }}
                onDragLeave={() => setOver((o) => (o === k ? null : o))}
                onDrop={(e) => {
                  e.preventDefault()
                  setOver(null)
                  const it = items.find((x) => x.id === e.dataTransfer.getData('text/plain'))
                  if (!it || keyOf(new Date(it.when)) === k) return
                  const t = new Date(it.when)
                  onMove(it, new Date(d.getFullYear(), d.getMonth(), d.getDate(), t.getHours(), t.getMinutes()).getTime())
                }}
              >
                <div className="mb-1 flex h-7 items-center justify-between">
                  <span className={`flex h-7 min-w-7 items-center justify-center rounded-full px-1 text-[13px] font-semibold ${isToday ? 'bg-ink text-white' : outside ? 'text-muted/60' : 'text-ink2'}`}>{d.getDate()}</span>
                  {!past && (
                    <button onClick={() => newOn(d)} aria-label={`New post on ${fullFmt.format(d)}`} className="flex h-7 w-7 items-center justify-center rounded-full text-muted opacity-0 hover:bg-paper hover:text-ink focus-visible:opacity-100 group-hover:opacity-100">
                      <Plus size={17} />
                    </button>
                  )}
                </div>
                <div className="grid gap-1">
                  {shown.map((it) => {
                    const l = look(it)
                    return (
                      <button
                        key={it.id}
                        draggable={movable(it)}
                        onDragStart={(e) => e.dataTransfer.setData('text/plain', it.id)}
                        onClick={() => onOpen(it.id)}
                        title={`${it.title}${it.accountName ? `\n@${it.accountName}` : ''}\n${l.name}`}
                        style={it.accountName ? { borderLeft: `4px solid ${ACCOUNT_COLOUR[it.accountName] || '#667085'}` } : undefined}
                        className={`flex w-full min-w-0 items-center gap-1.5 rounded-lg border p-1 text-left hover:shadow-md ${l.cls}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {it.thumb ? <img src={it.thumb} alt="" draggable={false} loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} className="h-10 w-8 shrink-0 rounded object-cover" /> : <span className="h-10 w-8 shrink-0 rounded bg-paper" />}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] font-semibold leading-tight">{it.title}</span>
                          <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-muted">
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${l.dot}`} />
                            <span className="truncate">{timeFmt.format(it.when)}</span>
                          </span>
                          <span className="mt-0.5 flex gap-0.5">
                            {(Object.keys(it.targets) as Platform[]).map((p) => (
                              <span key={p} aria-label={PLATFORM_NAME[p]} className={`rounded px-1 text-[9px] font-bold leading-[13px] text-white ${TAG[p][1]}`}>{TAG[p][0]}</span>
                            ))}
                          </span>
                        </span>
                      </button>
                    )
                  })}
                  {list.length > shown.length && (
                    <button onClick={() => setFull(k)} className="rounded px-1 text-left text-[12px] font-semibold text-ink2 hover:underline">+{list.length - shown.length} more</button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
