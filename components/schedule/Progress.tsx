'use client'

import type { Platform, ScheduleItem, Target } from '@/lib/schedule/types'
import { PLATFORM_NAME } from '@/lib/schedule/types'

type Step = { at: number; text: string; bad?: boolean }

/** Which step a place is on: 0 waiting, 1 sending, 2 processing, 3 posted. */
function stepOf(p: Platform, t: Target, item: ScheduleItem): Step {
  const ig = item.targets.instagram
  if (t.state === 'failed') return { at: t.containers?.length ? 2 : 1, text: 'Didn’t post', bad: true }
  if (t.state === 'done') return { at: 3, text: 'Posted' }
  if (t.state === 'sent') return { at: 3, text: 'Sent' }
  if (t.state === 'working') return t.containers?.length ? { at: 2, text: `${PLATFORM_NAME[p]} is processing it` } : { at: 1, text: 'Sending' }
  if (p === 'facebook' && ig && ig.state !== 'done') return { at: 0, text: ig.state === 'failed' ? 'On hold until Instagram works' : 'Next, after Instagram' }
  if (Object.entries(item.targets).some(([o, x]) => o !== p && x?.state === 'working')) return { at: 0, text: 'Waiting its turn' }
  return { at: 0, text: 'Starting' }
}

/** One bar per place, in three parts: sending, processing, posted. */
export default function Progress({ item }: { item: ScheduleItem }) {
  const list = (Object.entries(item.targets) as [Platform, Target][]).filter(([p]) => p !== 'phone')
  return (
    <div className="grid gap-3" role="status" aria-live="polite">
      {list.map(([p, t]) => {
        const s = stepOf(p, t, item)
        return (
          <div key={p}>
            <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
              <span className="font-semibold">{PLATFORM_NAME[p]}</span>
              <span className={s.bad ? 'font-semibold text-red-700' : s.at === 3 ? 'font-semibold text-emerald-700' : 'text-muted'}>
                {s.at === 3 && '✓ '}
                {s.text}
                {t.link && (
                  <a href={t.link} target="_blank" rel="noreferrer" className="ml-2 underline">
                    Open
                  </a>
                )}
              </span>
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-1" aria-hidden>
              {[1, 2, 3].map((n) => {
                const full = s.at === 3 || n < s.at
                const now = n === s.at && s.at < 3
                return (
                  <span key={n} className={`relative h-2 overflow-hidden rounded-full ${full ? (s.at === 3 ? 'bg-emerald-500' : 'bg-ink') : now && s.bad ? 'bg-red-600' : 'bg-rule'}`}>
                    {now && !s.bad && <span className="absolute inset-y-0 left-0 w-1/2 animate-scan rounded-full bg-ink" />}
                  </span>
                )
              })}
            </div>
            {t.state === 'failed' && t.error && <p className="mt-1 text-[12.5px] text-red-700">{t.error}</p>}
          </div>
        )
      })}
    </div>
  )
}
