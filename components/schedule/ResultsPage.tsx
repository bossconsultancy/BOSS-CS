'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PostKind, PostStat, Results } from '@/lib/schedule/resultTypes'
import { ACCOUNT_COLOUR } from '@/lib/schedule/accounts'
import { ApiError, call, getKey } from './client'
import { Hub, KeyGate } from './Hub'
import { analyse, median, reactions, type Tone } from '@/lib/schedule/insights'
import { Against, BestTimes, Card, Expert, Findings, Hundred, NextSteps, ScoreTile, Tag } from './ResultParts'

const DAY = 86_400_000
const BLUE = '#2E6DA4'
const KIND: Record<PostKind, string> = { reel: 'Reel', post: 'Photo', carousel: 'Carousel', story: 'Story' }
type Sort = 'views' | 'likes' | 'shares' | 'saved' | 'comments' | 'watch'
const SORT: Record<Sort, string> = { views: 'Views', likes: 'Likes', shares: 'Shares', saved: 'Saves', comments: 'Comments', watch: 'Watch time' }

const num = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${+(n / 1e3).toFixed(1)}K` : Math.round(n).toLocaleString('en-CA'))
const dayOf = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms)
const short = (d: string) => new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))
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
  const ins = useMemo(() => (data ? analyse(data, acct, period) : null), [data, acct, period])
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

        {data && v && ins && data.posts.length > 0 && (
          <>
            <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
              <ScoreTile s={{ name: 'Views', value: num(v.views), tone: moved(v.viewsChange), note: v.viewsChange === null ? `Last ${period} days` : `Against the ${period} days before` }} tag={arrow(v.viewsChange)} />
              {ins.scores.map((x) => <ScoreTile key={x.name} s={x} />)}
              <ScoreTile s={{ name: 'Followers', value: num(v.followers), tone: v.gained === null ? null : v.gained > 0 ? 'good' : v.gained < 0 ? 'fix' : 'watch', note: v.followersNote }} tag={v.gained === null ? undefined : v.gained > 0 ? 'Growing' : v.gained < 0 ? 'Shrinking' : 'Flat'} />
            </div>

            <NextSteps list={[...ins.findings].sort((a, b) => b.weight - a.weight).slice(0, 3)} />
            <Expert key={acct} acct={acct} enough={ins.sample >= 6} />
            {ins.funnel && <Hundred f={ins.funnel} />}
            <Findings list={ins.findings} sample={ins.sample} />

            <Card title="Views per day">
              <Line days={v.days} />
            </Card>
            <BestTimes heat={ins.heat} parts={ins.parts} />
            {(ins.formats.length > 1 || ins.topics.length > 1) && (
              <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
                <Against title="Which topics win" rows={ins.topics} />
                <Against title="Which formats win" rows={ins.formats} />
              </div>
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

const moved = (n: number | null): Tone | null => (n === null ? null : n >= 5 ? 'good' : n <= -5 ? 'fix' : 'watch')
const arrow = (n: number | null) => (n === null ? undefined : n >= 5 ? `Up ${n}%` : n <= -5 ? `Down ${-n}%` : `Steady (${n > 0 ? '+' : ''}${n}%)`)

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
  const days = cur.filter((d) => accts.some((a) => r.days[a.id]?.[d]?.views !== undefined)).map((d) => ({ d, v: accts.reduce((s, a) => s + (r.days[a.id]?.[d]?.views || 0), 0), n: r.posts.filter((p) => p.kind !== 'story' && (!acct || p.acct === acct) && dayOf(p.at) === d).length }))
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
    gained: since ? gained : null, followers: accts.reduce((s, a) => s + a.followers, 0), followersNote: since ? `${gained >= 0 ? '+' : ''}${num(gained)} since ${short(since)}` : 'Growth shows from tomorrow',
    watch: mean('watch'), skip: mean('skip'), days,
  }
}

/* ---------- pieces ---------- */

function Line({ days }: { days: { d: string; v: number; n: number }[] }) {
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
  const max = Math.max(4, [1, 1.2, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * pow).find((k) => k >= top * 1.08) || 12 * pow)
  const x = (i: number) => L + (i / (days.length - 1)) * (W - L - R)
  const y = (v: number) => T + (1 - v / max) * (H - T - B)
  const path = days.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const step = Math.max(1, Math.ceil(days.length / Math.min(7, W / 80)))
  const peak = days.reduce((b, p, i) => (p.v > days[b].v ? i : b), 0)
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
        {days.map((p, i) => (i % step === 0 && i <= days.length - 1 - step * 0.85) || i === days.length - 1 ? <text key={p.d} x={x(i)} y={H - 6} textAnchor={i === days.length - 1 ? 'end' : i ? 'middle' : 'start'} fontSize="13" fill="#6B7A86">{short(p.d)}</text> : null)}
        <path d={`${path}L${x(days.length - 1)},${y(0)}L${L},${y(0)}Z`} fill={BLUE} opacity=".09" />
        <path d={path} fill="none" stroke={BLUE} strokeWidth="2.5" strokeLinejoin="round" />
        {days.map((p, i) => (p.n ? <circle key={p.d} cx={x(i)} cy={y(0)} r="4" fill="#E3A008" stroke="#fff" strokeWidth="1.5" /> : null))}
        {at === null && days[peak].v > 0 && (
          <>
            <circle cx={x(peak)} cy={y(days[peak].v)} r="5" fill="#1F9D68" stroke="#fff" strokeWidth="2" />
            <text x={Math.max(L + 40, Math.min(W - R - 40, x(peak)))} y={y(days[peak].v) - 9} textAnchor="middle" fontSize="13" fontWeight="600" fill="#24384A">{num(days[peak].v)}</text>
          </>
        )}
        {at !== null && (
          <>
            <line x1={x(at)} x2={x(at)} y1={T} y2={y(0)} stroke="#93A1AC" />
            <circle cx={x(at)} cy={y(days[at].v)} r="5" fill={BLUE} stroke="#fff" strokeWidth="2" />
          </>
        )}
      </svg>
      {at !== null && (
        <div className="pointer-events-none absolute top-0 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-[13px] text-white" style={{ left: `clamp(60px, ${(x(at) / W) * 100}%, calc(100% - 60px))` }}>
          <b>{num(days[at].v)}</b> · {short(days[at].d)}{days[at].n ? ` · ${days[at].n} post${days[at].n > 1 ? 's' : ''}` : ''}
        </div>
      )}
      <p className="mt-2 flex flex-wrap gap-x-4 text-[13px] text-muted"><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: '#E3A008' }} />Day you posted</span><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: '#1F9D68' }} />Best day</span></p>
      <details className="mt-2 text-[13px] text-muted">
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
  const ready = Date.now() - p.at > 2 * DAY
  const react = p.views && p.views >= 50 ? (reactions(p) / p.views) * 100 : null
  const good = (n: number | null | undefined, hi: number, lo: number, flip = false) => (n === null || n === undefined ? '' : (flip ? n <= hi : n >= hi) ? 'text-emerald-700' : (flip ? n > lo : n < lo) ? 'text-red-700' : 'text-amber-700')
  const stats: [string, string | undefined, string?][] = [
    ['Views', p.views !== undefined ? num(p.views) : undefined],
    ...(p.kind === 'story' ? [['Replies', p.replies !== undefined ? num(p.replies) : undefined] as [string, string | undefined, string?]] : [
      ['Likes', p.likes !== undefined ? num(p.likes) : undefined] as [string, string | undefined, string?],
      ['Comments', p.comments !== undefined ? num(p.comments) : undefined] as [string, string | undefined, string?],
      ['Saves', p.saved !== undefined ? num(p.saved) : undefined] as [string, string | undefined, string?],
    ]),
    ['Shares', p.shares !== undefined ? num(p.shares) : undefined],
    ...(p.kind !== 'story' ? [['React', react === null ? undefined : `${react.toFixed(1)}%`, good(react, 3, 1.5)] as [string, string | undefined, string?]] : []),
    ...(p.kind === 'reel' ? [['Watched', p.watch !== undefined ? `${p.watch} s` : undefined] as [string, string | undefined, string?], ['Leave in 3 s', p.skip !== undefined ? `${p.skip}%` : undefined, good(p.skip, 50, 66, true)] as [string, string | undefined, string?]] : []),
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
          {ready && times > 0 && (times >= 1.5 ? <Tag tone="good">{times.toFixed(1)}× usual</Tag> : times < 0.6 ? <Tag tone="fix">{times.toFixed(1)}× usual</Tag> : null)}
          {p.fb ? <span>+ {num(p.fb)} on Facebook</span> : null}
        </span>
      </span>
      <span className="grid w-full grid-cols-4 gap-x-3 gap-y-2 pl-9 sm:flex sm:w-auto sm:justify-end sm:gap-5 sm:pl-0">
        {stats.map(([n, val, colour]) => (
          <span key={n} className="min-w-0 whitespace-nowrap sm:min-w-[44px] sm:text-right">
            <span className={`block text-[15px] font-semibold tabular-nums ${colour || ''}`}>{val ?? '–'}</span>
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
