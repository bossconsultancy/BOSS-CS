'use client'

import { useEffect, useState } from 'react'
import type { Finding, Group, Insights, Score, Tone } from '@/lib/schedule/insights'
import type { ExpertReport } from '@/lib/schedule/resultTypes'
import { call } from './client'

/** Green, yellow and red always come with a sign and a word, so nobody has to rely on the colour. */
export const TONE: Record<Tone, { word: string; sign: string; hex: string; soft: string; text: string; border: string; solid: string }> = {
  good: { word: 'Good', sign: '✓', hex: '#1F9D68', soft: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200', solid: 'bg-emerald-600' },
  watch: { word: 'Improve', sign: '!', hex: '#E3A008', soft: 'bg-amber-50', text: 'text-amber-900', border: 'border-amber-200', solid: 'bg-amber-500' },
  fix: { word: 'Fix first', sign: '✕', hex: '#D64545', soft: 'bg-red-50', text: 'text-red-800', border: 'border-red-200', solid: 'bg-red-600' },
}

export function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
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

export function Tag({ tone, children }: { tone: Tone; children?: React.ReactNode }) {
  const t = TONE[tone]
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-semibold ${t.soft} ${t.text}`}>
      <span aria-hidden>{t.sign}</span>
      {children ?? t.word}
    </span>
  )
}

export function ScoreTile({ s, tag }: { s: Score; tag?: string }) {
  const t = s.tone ? TONE[s.tone] : null
  return (
    <div className={`rounded-2xl border p-4 ${t ? `${t.soft} ${t.border}` : 'border-rule bg-white'}`}>
      <div className="text-[13px] leading-snug text-ink2">{s.name}</div>
      <div className="mt-1 font-display text-[28px] font-semibold leading-none sm:text-[32px]">{s.value}</div>
      <div className="mt-2.5 space-y-1.5 text-[12.5px] text-ink2">
        {s.tone && <Tag tone={s.tone}>{tag}</Tag>}
        <div>{s.note}</div>
      </div>
    </div>
  )
}

/** What happens to 100 people who start a reel. */
export function Hundred({ f }: { f: NonNullable<Insights['funnel']> }) {
  return (
    <Card title="Out of 100 people who see a reel">
      <div className="flex h-12 gap-[2px] overflow-hidden rounded-lg text-[14px] font-semibold text-white" role="img" aria-label={`${f.leave} leave in the first 3 seconds, ${f.stay} keep watching`}>
        <div className="flex items-center justify-center" style={{ width: `${f.leave}%`, background: TONE.fix.hex }}>{f.leave >= 8 && f.leave}</div>
        <div className="flex items-center justify-center" style={{ width: `${f.stay}%`, background: TONE.good.hex }}>{f.stay >= 8 && f.stay}</div>
      </div>
      <div className="mt-2.5 flex flex-wrap justify-between gap-x-6 gap-y-1 text-[14px]">
        <span><b>{f.leave}</b> leave in the first 3 seconds</span>
        <span><b>{f.stay}</b> keep watching</span>
        <span>about <b>{f.react < 1 ? f.react.toFixed(1) : Math.round(f.react)}</b> reactions in total</span>
      </div>
    </Card>
  )
}

export function NextSteps({ list }: { list: Finding[] }) {
  if (!list.length) return null
  return (
    <Card title="Do this next">
      <ol className="grid gap-3 lg:grid-cols-3">
        {list.map((f, i) => (
          <li key={f.id} className={`flex flex-col rounded-xl border p-4 ${TONE[f.tone].soft} ${TONE[f.tone].border}`}>
            <span className="flex items-center gap-2">
              <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[14px] font-bold text-white ${TONE[f.tone].solid}`}>{i + 1}</span>
              <Tag tone={f.tone}>{f.tone === 'good' ? 'Do more' : undefined}</Tag>
            </span>
            <h3 className="mt-3 text-[16px] font-semibold leading-snug">{f.title}</h3>
            <p className="mt-1.5 text-[14.5px] leading-relaxed">{f.action}</p>
            <p className="mt-auto pt-3 text-[13px] text-ink2">{f.proof}</p>
          </li>
        ))}
      </ol>
    </Card>
  )
}

export function Findings({ list, sample }: { list: Finding[]; sample: number }) {
  const cols: [string, Tone[]][] = [
    ['What’s working', ['good']],
    ['What’s holding you back', ['fix', 'watch']],
  ]
  return (
    <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
      {cols.map(([title, tones]) => {
        const l = list.filter((f) => tones.includes(f.tone))
        return (
          <section key={title} className="rounded-2xl border border-rule bg-white p-5">
            <h2 className="font-display text-[17px] font-semibold">{title}</h2>
            {!l.length && <p className="mt-3 text-[14.5px] text-muted">{sample < 20 ? 'Needs a few more posts to say.' : 'Nothing stands out.'}</p>}
            <ul className="mt-2 divide-y divide-rule">
              {l.map((f) => (
                <li key={f.id} className="flex gap-3 py-3.5">
                  <span aria-hidden className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-white ${TONE[f.tone].solid}`}>{TONE[f.tone].sign}</span>
                  <div className="min-w-0">
                    <p className="text-[15.5px] font-semibold leading-snug">{f.title} {f.sure === 'early' && <span className="ml-1 whitespace-nowrap rounded-full bg-paper px-2 py-0.5 text-[11.5px] font-medium text-muted" title="Based on few posts, so it may change">early sign</span>}</p>
                    <p className="mt-0.5 text-[13.5px] text-muted">{f.proof}</p>
                    <p className="mt-1 text-[14.5px] leading-snug">→ {f.action}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

const toneOf = (times: number): Tone => (times >= 1.15 ? 'good' : times <= 0.85 ? 'fix' : 'watch')
const times = (n: number) => `${n >= 10 ? Math.round(n) : n.toFixed(1)}×`

export function Against({ title, rows }: { title: string; rows: Group[] }) {
  if (rows.length < 2) return null
  const max = Math.max(1.3, ...rows.map((r) => r.times))
  return (
    <section className="rounded-2xl border border-rule bg-white p-5">
      <h2 className="font-display text-[17px] font-semibold">{title}</h2>
      <div className="relative mt-4 space-y-2.5">
        {rows.map((r) => (
          <div key={r.name} className="grid grid-cols-[minmax(0,130px)_1fr_40px] items-center gap-3 text-[14px]" title={`${r.name}: ${times(r.times)} your usual views, ${r.n} posts`}>
            <span className="leading-tight">{r.name}<span className="block text-[12px] text-muted">{r.n} posts</span></span>
            <span className="relative h-5">
              <span className="absolute inset-y-0 left-0 rounded-r" style={{ width: `${Math.max(2, (r.times / max) * 100)}%`, background: TONE[toneOf(r.times)].hex }} />
              <span className="absolute -inset-y-1.5 w-px bg-ink/60" style={{ left: `${(1 / max) * 100}%` }} />
            </span>
            <b className="text-right tabular-nums">{times(r.times)}</b>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[12.5px] text-muted">The line is your usual post (1×).</p>
    </section>
  )
}

export function BestTimes({ heat, parts }: { heat: Insights['heat']; parts: string[] }) {
  return (
    <Card title="Best time to post" right={<span className="flex gap-1.5">{(['good', 'watch', 'fix'] as Tone[]).map((t) => <Tag key={t} tone={t}>{t === 'good' ? 'Above usual' : t === 'watch' ? 'Usual' : 'Below'}</Tag>)}</span>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] table-fixed border-separate border-spacing-[3px] text-center text-[13.5px]">
          <thead>
            <tr>
              <th className="w-[92px]" />
              {parts.map((p) => <th key={p} className="pb-1 font-medium text-muted">{p}</th>)}
            </tr>
          </thead>
          <tbody>
            {heat.map((row) => (
              <tr key={row.day}>
                <th className="pr-2 text-left font-medium">{row.day}</th>
                {row.cells.map((c, i) =>
                  c ? (
                    <td key={i} title={`${c.name}: ${times(c.times)} your usual views, ${c.n} post${c.n > 1 ? 's' : ''}`} className={`h-10 rounded-md font-semibold ${c.n < 5 ? `${TONE[toneOf(c.times)].soft} ${TONE[toneOf(c.times)].text}` : ''}`} style={c.n >= 5 ? { background: TONE[toneOf(c.times)].hex, color: toneOf(c.times) === 'watch' ? '#1D2C37' : '#fff' } : undefined}>
                      {times(c.times)}
                      <span className="block text-[11px] font-normal opacity-85">{c.n} post{c.n > 1 ? 's' : ''}</span>
                    </td>
                  ) : (
                    <td key={i} className="h-10 rounded-md bg-paper text-muted" title="Not tried yet">·</td>
                  )
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[12.5px] text-muted">Toronto time. Pale boxes have fewer than 5 posts, so they may be luck. A dot is a time you haven’t tried.</p>
    </Card>
  )
}

/** The written report. A new one is made once a week, when somebody opens the page. */
export function Expert({ acct, enough }: { acct: string; enough: boolean }) {
  const [reports, setReports] = useState<Record<string, ExpertReport> | null>(null)
  const [ai, setAi] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const id = acct || 'all'
  const r = reports?.[id]

  async function write() {
    setBusy(true)
    setError('')
    try {
      const x = await call<{ report: ExpertReport }>('/api/results/expert', { method: 'POST', body: JSON.stringify({ acct }) })
      setReports((old) => ({ ...old, [id]: x.report }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The report didn’t come through')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    call<{ reports: Record<string, ExpertReport>; ai: boolean }>('/api/results/expert').then((x) => { setReports(x.reports); setAi(x.ai) }, (e) => setError(e instanceof Error ? e.message : ''))
  }, [])
  useEffect(() => {
    // The report for all accounts renews itself weekly; one account's report is made when asked for.
    if (reports && ai && enough && !busy && !error && !acct && (!r || Date.now() - r.at > 7 * 86_400_000)) write()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reports, acct, enough])

  if (!ai || !enough) return null
  return (
    <section className="mt-4 rounded-2xl bg-ink p-5 text-white sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-[17px] font-semibold">Marketing expert</h2>
        {r && <span className="text-[13px] text-white/60">{new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric' }).format(r.at)}</span>}
        <button onClick={write} disabled={busy || !reports} className="ml-auto rounded-full bg-white/15 px-3.5 py-1.5 text-[13.5px] font-medium hover:bg-white/25 disabled:opacity-60">{busy ? 'Reading your posts…' : r ? 'New report' : 'Write my report'}</button>
      </div>
      {error && <p className="mt-3 rounded-lg bg-red-500/25 px-3 py-2 text-[14px]">{error}</p>}
      {busy && !r && <p className="mt-4 text-white/70">Reading your best and weakest posts. About half a minute.</p>}
      {r && (
        <>
          <p className="mt-4 max-w-3xl font-display text-[21px] font-semibold leading-snug sm:text-[24px]">{r.headline}</p>
          {r.summary && <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-white/80">{r.summary}</p>}
          {(r.working.length > 0 || r.failing.length > 0) && (
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {([['good', r.working], ['fix', r.failing]] as [Tone, string[]][]).filter(([, l]) => l.length).map(([t, l]) => (
                <ul key={t} className="space-y-2 rounded-xl bg-white/[.07] p-4 text-[14.5px] leading-snug">
                  {l.map((x) => <li key={x} className="flex gap-2.5"><span aria-label={t === 'good' ? 'Working' : 'Not working'} className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${TONE[t].solid}`}>{TONE[t].sign}</span>{x}</li>)}
                </ul>
              ))}
            </div>
          )}
          {r.ideas.length > 0 && (
            <>
              <h3 className="mb-2 mt-6 text-[14px] font-semibold text-white/70">Make these next</h3>
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {r.ideas.map((x) => (
                  <li key={x.title + x.hook} className="flex flex-col rounded-xl bg-white p-4 text-ink">
                    <span className="text-[12.5px] text-muted">{[x.format, x.language, x.when].filter(Boolean).join(' · ')}</span>
                    <b className="mt-1 text-[15.5px] leading-snug">{x.title}</b>
                    <span className="mt-2 rounded-lg bg-paper px-3 py-2 text-[14.5px]">“{x.hook}”</span>
                    {x.why && <span className="mt-2 text-[13px] text-ink2">{x.why}</span>}
                    <button onClick={() => navigator.clipboard?.writeText(`${x.title}\n${x.hook}`).then(() => { setCopied(x.hook); setTimeout(() => setCopied(''), 1500) })} className="mt-auto self-start pt-3 text-[13px] font-medium text-muted hover:text-ink">{copied === x.hook ? 'Copied' : 'Copy'}</button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {r.rewrites.length > 0 && (
            <>
              <h3 className="mb-2 mt-6 text-[14px] font-semibold text-white/70">Stronger first lines</h3>
              <ul className="space-y-2">
                {r.rewrites.map((x) => (
                  <li key={x.before} className="grid gap-x-4 gap-y-1 rounded-xl bg-white/[.07] p-4 text-[14.5px] md:grid-cols-2">
                    <span className="flex gap-2.5 text-white/60"><span aria-label="Before" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ${TONE.fix.solid}`}>✕</span><span className="line-clamp-2">{x.before}</span></span>
                    <span className="flex gap-2.5 font-medium"><span aria-label="After" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${TONE.good.solid}`}>✓</span>{x.after}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  )
}
