'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PostKind, PostStat, Results } from '@/lib/schedule/resultTypes'
import { ACCOUNT_COLOUR } from '@/lib/schedule/accounts'
import { ApiError, call, getKey } from './client'
import { Hub, KeyGate } from './Hub'

const DAY = 86_400_000
const BLUE = '#2E6DA4'
const KIND: Record<PostKind, string> = { reel: 'Reel', post: 'Photo', carousel: 'Carousel', story: 'Story' }
type Sort = 'views' | 'likes' | 'shares' | 'saved' | 'comments' | 'watch'
const SORT: Record<Sort, string> = { views: 'Views', likes: 'Likes', shares: 'Shares', saved: 'Saves', comments: 'Comments', watch: 'Watch time' }

const num = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${+(n / 1e3).toFixed(1)}K` : Math.round(n).toLocaleString('en-CA'))
const dayOf = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms)
const short = (d: string) => new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))
const median = (a: number[]) => {
  if (!a.length) return 0
  const s = [...a].sort((x, y) => x - y)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

export default function ResultsPage() {
  const [data, setData] = useState<Results | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [needKey, setNeedKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [acct, setAcct] = useState('')
  const [period, setPeriod] = useState(30)
  const [kind, setKind] = useState<PostKind | ''>('')
  const [sort, setSort] = useState<Sort>('views')
  const [more, setMore] = useState(false)

  const collect = useCallback(async (force: boolean) => {
    setBusy(true)
    try {
      setData(await call<Results>('/api/results', { method: 'POST', body: JSON.stringify({ force }) }))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t get the numbers')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (!getKey()) {
      setNeedKey(true)
      return
    }
    call<Results>('/api/results')
      .then((r) => {
        setData(r)
        if (Date.now() - r.at > 6 * 3600_000) collect(false) // the timer is late, or this is the first visit
      })
      .catch((e) => {
        if (e instanceof ApiError && e.needKey) setNeedKey(true)
        setError(e instanceof Error ? e.message : 'Couldn’t load the results')
      })
  }, [collect])

  const names = useMemo(() => Object.fromEntries((data?.accounts || []).map((a) => [a.id, a.username])), [data])
  const v = useMemo(() => (data ? summary(data, acct, period) : null), [data, acct, period])
  const tips = useMemo(() => (data ? whatWorks(data, acct) : []), [data, acct])
  const posts = useMemo(() => {
    if (!data) return []
    const since = Date.now() - period * DAY
    return data.posts.filter((p) => (!acct || p.acct === acct) && p.at >= since && p.seen && (kind ? p.kind === kind : p.kind !== 'story') && (sort !== 'watch' || p.watch !== undefined)).sort((a, b) => (b[sort] || 0) - (a[sort] || 0))
  }, [data, acct, period, kind, sort])
  const usual = useMemo(() => {
    const by: Record<string, number> = {}
    for (const a of data?.accounts || []) for (const k of ['reel', 'post', 'carousel', 'story'] as PostKind[]) {
      const list = (data?.posts || []).filter((p) => p.acct === a.id && p.kind === k && p.views !== undefined && Date.now() - p.at > 2 * DAY).map((p) => p.views!)
      if (list.length >= 5) by[a.id + k] = median(list)
    }
    return by
  }, [data])

  if (needKey)
    return (
      <Hub on="/results">
        <KeyGate error={error} />
      </Hub>
    )

  const empty = data && !data.posts.length && !busy
  const problems = (data?.accounts || []).filter((a) => a.problem && (!acct || a.id === acct))
  return (
    <Hub on="/results" actions={<button onClick={() => collect(true)} disabled={busy || !data} className="rounded-lg border border-rule bg-white px-3 py-1.5 font-medium hover:bg-paper">{busy ? 'Updating…' : '↻ Update'}</button>}>
      <div className="mx-auto max-w-[1240px] px-4 pb-20 pt-6 sm:px-8">
        {error && <div className="mb-4 rounded-xl bg-live/10 px-4 py-3 text-[14px] text-live">{error}</div>}
        {problems.map((a) => <div key={a.id} className="mb-3 rounded-xl bg-amber-50 px-4 py-2.5 text-[13.5px] text-amber-900">@{a.username}: {a.problem}</div>)}

        <div className="flex flex-wrap items-center gap-2 text-[14px]">
          {data && data.accounts.length > 1 && (
            <select value={acct} onChange={(e) => setAcct(e.target.value)} aria-label="Account" className="input w-auto py-1.5 text-[14px] font-medium">
              <option value="">All accounts</option>
              {data.accounts.map((a) => <option key={a.id} value={a.id}>@{a.username}</option>)}
            </select>
          )}
          {[7, 30, 90].map((d) => (
            <button key={d} onClick={() => setPeriod(d)} aria-pressed={period === d} className={`rounded-full px-3.5 py-1.5 font-medium ${period === d ? 'bg-ink text-white' : 'text-ink2 hover:bg-white'}`}>{d} days</button>
          ))}
          {data && data.at > 0 && <span className="ml-auto text-[13px] text-muted">Updated {new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(data.at)}</span>}
        </div>

        {(!data && !error) || (busy && !data?.posts.length) ? (
          <div className="mt-6 rounded-2xl border border-rule bg-white px-6 py-16 text-center text-ink2">{data ? 'Getting your numbers from Instagram. The first time takes a few minutes.' : 'Loading…'}</div>
        ) : null}
        {empty && !error && <div className="mt-6 rounded-2xl border border-dashed border-rule bg-white px-6 py-16 text-center text-ink2">No posts found yet. Press Update.</div>}

        {data && v && data.posts.length > 0 && (
          <>
            <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile name="Views" value={num(v.views)} change={v.viewsChange} />
              <Tile name="Likes, comments, shares, saves" value={num(v.actions)} change={v.actionsChange} />
              <Tile name="Followers" value={num(v.followers)} note={v.followersNote} />
              <Tile name="Average reel watch time" value={v.watch ? `${v.watch.toFixed(1)} s` : '–'} note={v.skip !== null ? `${Math.round(v.skip)}% leave in the first 3 s` : undefined} />
            </div>

            <Card title="Views per day">
              <Line days={v.days} />
            </Card>

            {tips.length > 0 && (
              <Card title="What works best">
                <ul className="grid gap-3 md:grid-cols-2">
                  {tips.map((t) => (
                    <li key={t.text} className="rounded-xl bg-paper px-4 py-3">
                      <p className="text-[15px] font-medium">{t.text}</p>
                      <p className="mt-0.5 text-[13px] text-muted">{t.from}</p>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            <Card
              title="Posts"
              right={
                <div className="flex flex-wrap items-center gap-1.5 text-[13.5px]">
                  {([['', 'All'], ['reel', 'Reels'], ['post', 'Photos'], ['carousel', 'Carousels'], ['story', 'Stories']] as [PostKind | '', string][]).map(([k, n]) => (
                    <button key={n} onClick={() => { setKind(k); if (k !== 'reel' && k !== '' && sort === 'watch') setSort('views') }} aria-pressed={kind === k} className={`rounded-full px-3 py-1 ${kind === k ? 'bg-ink text-white' : 'text-ink2 hover:bg-paper'}`}>{n}</button>
                  ))}
                  <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort by" className="input w-auto py-1 text-[13.5px]">
                    {(Object.keys(SORT) as Sort[]).map((s) => <option key={s} value={s}>Most {SORT[s].toLowerCase()}</option>)}
                  </select>
                </div>
              }
            >
              {!posts.length && <p className="py-6 text-center text-muted">Nothing in this period.</p>}
              <div className="divide-y divide-rule">
                {posts.slice(0, more ? 100 : 10).map((p, i) => <Row key={p.id} p={p} rank={i + 1} account={acct ? '' : names[p.acct]} usual={usual[p.acct + p.kind]} />)}
              </div>
              {posts.length > 10 && <button onClick={() => setMore(!more)} className="btn-line mx-auto mt-4 block px-5 py-2 text-[13.5px]">{more ? 'Show less' : `Show all ${posts.length}`}</button>}
            </Card>

            <AudienceCard data={data} acct={acct} />
          </>
        )}
      </div>
    </Hub>
  )
}

/* ---------- the sums ---------- */

function summary(r: Results, acct: string, period: number) {
  const accts = r.accounts.filter((a) => !acct || a.id === acct)
  const now = Date.now()
  const list = (from: number, n: number) => Array.from({ length: n }, (_, i) => dayOf(now - (from + n - i) * DAY))
  const total = (days: string[], k: 'views' | 'actions') => days.reduce((s, d) => s + accts.reduce((x, a) => x + (r.days[a.id]?.[d]?.[k] || 0), 0), 0)
  // A comparison is only fair when every day of both periods is there for every account.
  const full = (days: string[]) => days.every((d) => accts.every((a) => r.days[a.id]?.[d]?.views !== undefined))
  const cur = list(0, period)
  const prev = list(period, period)
  const change = (k: 'views' | 'actions') => {
    if (!full(cur) || !full(prev)) return null
    const b = total(prev, k)
    return b ? Math.round((total(cur, k) / b - 1) * 100) : null
  }
  const days = cur.filter((d) => accts.some((a) => r.days[a.id]?.[d]?.views !== undefined)).map((d) => ({ d, v: accts.reduce((s, a) => s + (r.days[a.id]?.[d]?.views || 0), 0) }))
  let gained = 0
  let since = ''
  for (const a of accts) {
    const known = Object.entries(r.days[a.id] || {}).filter(([d, x]) => x.followers !== undefined && d >= cur[0]).sort()
    if (known.length > 1) {
      gained += known[known.length - 1][1].followers! - known[0][1].followers!
      if (known[0][0] > since) since = known[0][0]
    }
  }
  const reels = r.posts.filter((p) => p.kind === 'reel' && (!acct || p.acct === acct) && p.at >= now - period * DAY)
  // Weighted by views, so one reel nobody saw doesn't move it.
  const mean = (k: 'watch' | 'skip') => {
    const l = reels.filter((p) => p[k] !== undefined && p.views)
    const w = l.reduce((s, p) => s + p.views!, 0)
    return w ? l.reduce((s, p) => s + p[k]! * p.views!, 0) / w : null
  }
  return {
    views: total(cur, 'views'), viewsChange: change('views'), actions: total(cur, 'actions'), actionsChange: change('actions'),
    followers: accts.reduce((s, a) => s + a.followers, 0), followersNote: since ? `${gained >= 0 ? '+' : ''}${num(gained)} since ${short(since)}` : 'Growth shows from tomorrow',
    watch: mean('watch'), skip: mean('skip'), days,
  }
}

/** Plain comparisons from your own posts. Each needs at least 5 posts on both sides. */
function whatWorks(r: Results, acct: string): { text: string; from: string }[] {
  const old = Date.now() - 2 * DAY
  const all = r.posts.filter((p) => (!acct || p.acct === acct) && p.kind !== 'story' && p.views && p.at < old && p.at > Date.now() - 180 * DAY)
  // Views compared with what's normal for that account, so a big account doesn't decide everything.
  const base = Object.fromEntries(r.accounts.map((a) => [a.id, median(all.filter((p) => p.acct === a.id).map((p) => p.views!)) || 1]))
  const rel = (l: PostStat[]) => median(l.map((p) => p.views! / base[p.acct]))
  const out: { text: string; from: string }[] = []
  const versus = (a: PostStat[], b: PostStat[], an: string, bn: string) => {
    if (a.length < 5 || b.length < 5) return
    const [x, y] = [rel(a), rel(b)]
    if (!x || !y) return
    const [hi, lo, times] = x >= y ? [an, bn, x / y] : [bn, an, y / x]
    out.push({ text: times < 1.15 ? `${an} and ${bn.toLowerCase()} get about the same views.` : `${hi} get ${times.toFixed(1)}× the views of ${lo.toLowerCase()}.`, from: `${a.length} ${an.toLowerCase()}, ${b.length} ${bn.toLowerCase()}` })
  }
  versus(all.filter((p) => p.kind === 'reel'), all.filter((p) => p.kind !== 'reel'), 'Reels', 'Photo posts')
  const ta = all.filter((p) => p.lang === 'ta')
  const en = all.filter((p) => p.lang === 'en')
  if (ta.length >= 5 && en.length >= 5) {
    const t = rel(ta) / rel(en)
    out.push({ text: t > 1.15 ? `Tamil captions get ${t.toFixed(1)}× the views of English ones.` : t < 0.87 ? `English captions get ${(1 / t).toFixed(1)}× the views of Tamil ones.` : 'Tamil and English captions get about the same views.', from: `${ta.length} in Tamil, ${en.length} in English` })
  }
  const parts: Record<string, PostStat[]> = {}
  for (const p of all) {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', hour: 'numeric', hourCycle: 'h23' }).format(p.at)
    const h = Number(f)
    const part = h < 5 ? 'at night' : h < 11 ? 'in the morning (5 to 11)' : h < 15 ? 'around midday (11 to 3)' : h < 18 ? 'in the afternoon (3 to 6)' : 'in the evening (after 6)'
    ;(parts[part] ??= []).push(p)
  }
  const best = (groups: Record<string, PostStat[]>) => {
    const g = Object.entries(groups).filter(([, l]) => l.length >= 5).map(([k, l]) => ({ k, n: l.length, s: rel(l) })).sort((a, b) => b.s - a.s)
    return g.length >= 2 && g[0].s / g[g.length - 1].s >= 1.15 ? g[0] : null
  }
  const t = best(parts)
  if (t) out.push({ text: `Posting ${t.k} works best.`, from: `${t.n} posts at that time (Toronto)` })
  const week: Record<string, PostStat[]> = {}
  for (const p of all) (week[new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', weekday: 'long' }).format(p.at)] ??= []).push(p)
  const d = best(week)
  if (d) out.push({ text: `${d.k} is your best day.`, from: `${d.n} posts on a ${d.k}` })
  const reels = all.filter((p) => p.skip !== undefined && p.views! >= 50)
  if (reels.length >= 10) {
    const s = [...reels].sort((a, b) => a.skip! - b.skip!)
    const cut = Math.floor(s.length / 3)
    const [lo, hi] = [rel(s.slice(0, cut)), rel(s.slice(-cut))]
    if (lo / hi >= 1.15) out.push({ text: `Reels with a strong first 3 seconds get ${(lo / hi).toFixed(1)}× the views.`, from: `${reels.length} reels, by how many people stay` })
  }
  return out
}

/* ---------- pieces ---------- */

function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-4 rounded-2xl border border-rule bg-white p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[17px] font-semibold">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  )
}

function Tile({ name, value, change, note }: { name: string; value: string; change?: number | null; note?: string }) {
  return (
    <div className="rounded-2xl border border-rule bg-white p-4 sm:p-5">
      <div className="text-[13px] leading-snug text-muted">{name}</div>
      <div className="mt-1 font-display text-[28px] font-semibold leading-none sm:text-[34px]">{value}</div>
      {change !== undefined && change !== null && <div className={`mt-2 text-[13px] ${change >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{change >= 0 ? '▲' : '▼'} {Math.abs(change)}% on the period before</div>}
      {note && <div className="mt-2 text-[13px] text-muted">{note}</div>}
    </div>
  )
}

function Line({ days }: { days: { d: string; v: number }[] }) {
  const [at, setAt] = useState<number | null>(null)
  const [W, setW] = useState(1000)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!box.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  if (days.length < 2) return <div ref={box}><p className="text-muted">The chart starts after two days of numbers.</p></div>
  const H = 220, L = 52, B = 26, T = 12, R = 12
  const top = Math.max(...days.map((x) => x.v), 1)
  const pow = 10 ** Math.floor(Math.log10(top))
  const max = Math.max(4, [1, 2, 2.5, 5, 10].map((k) => k * pow).find((k) => k >= top)!)
  const x = (i: number) => L + (i / (days.length - 1)) * (W - L - R)
  const y = (v: number) => T + (1 - v / max) * (H - T - B)
  const path = days.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const step = Math.max(1, Math.ceil(days.length / Math.min(7, W / 80)))
  return (
    <div className="relative" ref={box}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={`Views per day from ${short(days[0].d)} to ${short(days[days.length - 1].d)}`}
        onPointerMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect()
          setAt(Math.max(0, Math.min(days.length - 1, Math.round((((e.clientX - b.left) / b.width) * W - L) / ((W - L - R) / (days.length - 1))))))
        }}
        onPointerLeave={() => setAt(null)}
      >
        {[0, 0.5, 1].map((k) => (
          <g key={k}>
            <line x1={L} x2={W - R} y1={y(max * k)} y2={y(max * k)} stroke="#E3E8EC" />
            <text x={L - 10} y={y(max * k) + 4} textAnchor="end" fontSize="13" fill="#6B7A86">{num(max * k)}</text>
          </g>
        ))}
        {days.map((p, i) => (i % step === 0 && i <= days.length - 1 - step / 2) || i === days.length - 1 ? <text key={p.d} x={x(i)} y={H - 6} textAnchor={i === days.length - 1 ? 'end' : i ? 'middle' : 'start'} fontSize="13" fill="#6B7A86">{short(p.d)}</text> : null)}
        <path d={`${path}L${x(days.length - 1)},${y(0)}L${L},${y(0)}Z`} fill={BLUE} opacity=".09" />
        <path d={path} fill="none" stroke={BLUE} strokeWidth="2.5" strokeLinejoin="round" />
        {at !== null && (
          <>
            <line x1={x(at)} x2={x(at)} y1={T} y2={y(0)} stroke="#93A1AC" />
            <circle cx={x(at)} cy={y(days[at].v)} r="5" fill={BLUE} stroke="#fff" strokeWidth="2" />
          </>
        )}
      </svg>
      {at !== null && (
        <div className="pointer-events-none absolute top-0 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-[13px] text-white" style={{ left: `clamp(60px, ${(x(at) / W) * 100}%, calc(100% - 60px))` }}>
          <b>{num(days[at].v)}</b> · {short(days[at].d)}
        </div>
      )}
      <details className="mt-3 text-[13px] text-muted">
        <summary className="cursor-pointer">Show as a table</summary>
        <div className="mt-2 max-h-56 overflow-y-auto">
          <table className="w-full max-w-xs text-ink"><tbody>{[...days].reverse().map((p) => <tr key={p.d} className="border-b border-rule"><td className="py-1">{short(p.d)}</td><td className="py-1 text-right tabular-nums">{p.v.toLocaleString('en-CA')}</td></tr>)}</tbody></table>
        </div>
      </details>
    </div>
  )
}

function Row({ p, rank, account, usual }: { p: PostStat; rank: number; account?: string; usual?: number }) {
  const times = usual && p.views ? p.views / usual : 0
  const stats: [string, string | undefined][] = [
    ['Views', p.views !== undefined ? num(p.views) : undefined],
    ...(p.kind === 'story' ? [['Replies', p.replies !== undefined ? num(p.replies) : undefined] as [string, string | undefined]] : [
      ['Likes', p.likes !== undefined ? num(p.likes) : undefined] as [string, string | undefined],
      ['Comments', p.comments !== undefined ? num(p.comments) : undefined] as [string, string | undefined],
      ['Saves', p.saved !== undefined ? num(p.saved) : undefined] as [string, string | undefined],
    ]),
    ['Shares', p.shares !== undefined ? num(p.shares) : undefined],
    ...(p.kind === 'reel' ? [['Watched', p.watch !== undefined ? `${p.watch} s` : undefined] as [string, string | undefined], ['Leave in 3 s', p.skip !== undefined ? `${p.skip}%` : undefined] as [string, string | undefined]] : []),
  ]
  return (
    <a href={p.link} target="_blank" rel="noreferrer" className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 hover:bg-paper/60 sm:flex-nowrap">
      <span className="w-5 shrink-0 text-right text-[13px] tabular-nums text-muted">{rank}</span>
      <span className="relative flex h-16 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-paper2 text-[11px] text-muted">
        {KIND[p.kind]}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {p.thumb && <img src={p.thumb} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} />}
      </span>
      <span className="min-w-0 flex-1 basis-0">
        <span className="line-clamp-2 text-[14.5px] leading-snug">{p.text || KIND[p.kind]}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12.5px] text-muted">
          {KIND[p.kind]} · {new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric' }).format(p.at)}
          {account && <><span className="ml-1 h-1.5 w-1.5 rounded-full" style={{ background: ACCOUNT_COLOUR[account] || BLUE }} />@{account}</>}
          {times >= 1.5 && <b className="font-semibold text-emerald-700">{times.toFixed(1)}× your usual</b>}
          {p.fb ? <span>+ {num(p.fb)} on Facebook</span> : null}
        </span>
      </span>
      <span className="grid w-full grid-cols-4 gap-x-3 gap-y-2 pl-9 sm:flex sm:w-auto sm:justify-end sm:gap-5 sm:pl-0">
        {stats.map(([n, val]) => (
          <span key={n} className="min-w-0 whitespace-nowrap sm:min-w-[44px] sm:text-right">
            <span className="block text-[15px] font-semibold tabular-nums">{val ?? '–'}</span>
            <span className="block text-[11.5px] text-muted">{n}</span>
          </span>
        ))}
      </span>
    </a>
  )
}

function AudienceCard({ data, acct }: { data: Results; acct: string }) {
  const list = data.accounts.filter((a) => a.audience && (acct ? a.id === acct : a.audience.who === 'followers'))
  const add = (k: 'city' | 'country' | 'age' | 'gender') => {
    const m = new Map<string, number>()
    for (const a of list) for (const [n, c] of a.audience![k]) m.set(n, (m.get(n) || 0) + c)
    return [...m].sort((a, b) => b[1] - a[1])
  }
  if (!list.length)
    return (
      <Card title="Your audience">
        <p className="text-[14.5px] text-muted">Instagram shares this once an account has 100 followers.</p>
      </Card>
    )
  const region = new Intl.DisplayNames(['en'], { type: 'region' })
  const country = add('country').map(([c, n]): [string, number] => [/^[A-Z]{2}$/.test(c) ? region.of(c) || c : c, n])
  const gender = add('gender').map(([g, n]): [string, number] => [g === 'F' ? 'Women' : g === 'M' ? 'Men' : 'Not said', n])
  return (
    <Card title={acct && list[0].audience!.who === 'engaged' ? 'People who react to your posts' : 'Where your followers are'} right={!acct && data.accounts.length > list.length ? <span className="text-[13px] text-muted">{list.map((a) => `@${a.username}`).join(', ')}</span> : undefined}>
      <div className="grid gap-x-10 gap-y-7 md:grid-cols-2">
        <Bars name="Cities" rows={add('city').slice(0, 8)} />
        <Bars name="Countries" rows={country.slice(0, 8)} />
        <Bars name="Age" rows={add('age').sort((a, b) => a[0].localeCompare(b[0]))} />
        <Bars name="Gender" rows={gender} />
      </div>
    </Card>
  )
}

function Bars({ name, rows }: { name: string; rows: [string, number][] }) {
  if (!rows.length) return null
  const max = Math.max(...rows.map((r) => r[1]))
  return (
    <div>
      <h3 className="mb-2 text-[13px] font-semibold text-ink2">{name}</h3>
      <div className="space-y-1.5">
        {rows.map(([n, c]) => (
          <div key={n} className="grid grid-cols-[minmax(0,140px)_1fr_48px] items-center gap-3 text-[13.5px]" title={`${n}: ${c.toLocaleString('en-CA')}`}>
            <span className="truncate">{n}</span>
            <span className="h-3.5"><span className="block h-full rounded-r" style={{ width: `${Math.max(1, (c / max) * 100)}%`, background: BLUE }} /></span>
            <span className="text-right tabular-nums text-muted">{num(c)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
