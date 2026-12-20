import 'server-only'
import type { Platform, ScheduleItem, Target } from './types'
import { loadQueue, updateQueue } from './store'
import { stepInstagram } from './instagram'
import { stepYoutube } from './youtube'
import { stepTiktok } from './tiktok'

// One timer tick: find what's due, claim it (so two ticks never post the same thing),
// do the work, and write the result back.

const LOCK_MS = 5 * 60_000
const YOUTUBE_EARLY_MS = 7 * 24 * 3600_000 // upload Shorts up to a week ahead; YouTube publishes them on time

type Job = { id: string; platform: Exclude<Platform, 'phone'> }

function due(item: ScheduleItem, p: Platform, t: Target, now: number): boolean {
  if (p === 'phone') return false
  if (t.lockUntil && t.lockUntil > now) return false
  if (p === 'instagram') return (t.state === 'waiting' || t.state === 'working') && item.when <= now + 30_000
  if (p === 'youtube') return t.state === 'waiting' && item.when - now <= YOUTUBE_EARLY_MS
  if (p === 'tiktok') return t.state === 'waiting' && item.when <= now + 30_000
  return false
}

const posted = (t: Target) => t.state === 'done'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function runDue(budgetMs = 200_000): Promise<{ checked: number; worked: { id: string; platform: string; result: string }[] }> {
  const started = Date.now()
  const { items } = await loadQueue()
  const now = Date.now()
  const jobs: Job[] = []
  for (const it of items) for (const [p, t] of Object.entries(it.targets) as [Platform, Target][]) if (t && due(it, p, t, now)) jobs.push({ id: it.id, platform: p as Job['platform'] })
  // Oldest first; Instagram before the slower video uploads.
  jobs.sort((a, b) => (a.platform === 'instagram' ? 0 : 1) - (b.platform === 'instagram' ? 0 : 1))

  const worked: { id: string; platform: string; result: string }[] = []
  for (const job of jobs) {
    if (Date.now() - started > budgetMs * 0.6) break

    // Claim it.
    const claimed = await updateQueue((list) => {
      const it = list.find((x) => x.id === job.id)
      const t = it?.targets[job.platform]
      if (!it || !t || !due(it, job.platform, t, Date.now())) return null
      t.lockUntil = Date.now() + LOCK_MS
      if (t.state === 'waiting') t.state = 'working'
      t.tries = (t.tries || 0) + 1
      it.updated = Date.now()
      return { item: JSON.parse(JSON.stringify(it)) as ScheduleItem, target: { ...t } as Target }
    })
    if (!claimed) continue

    const { item, target } = claimed
    let error: string | undefined
    try {
      if (job.platform === 'instagram') {
        // Keep stepping while there's time: create containers, wait for Instagram to process, publish.
        while (!posted(target) && Date.now() - started < budgetMs) {
          const before = JSON.stringify(target)
          await stepInstagram(item, target)
          if (posted(target)) break
          if (JSON.stringify(target) === before) await sleep(5000) // still processing
        }
      } else if (job.platform === 'youtube') await stepYoutube(item, target)
      else await stepTiktok(item, target)
    } catch (e) {
      error = e instanceof Error ? e.message : 'Something went wrong'
    }

    await updateQueue((list) => {
      const it = list.find((x) => x.id === job.id)
      const t = it?.targets[job.platform]
      if (!it || !t) return
      Object.assign(t, target, { lockUntil: undefined })
      if (error) {
        t.state = 'failed'
        t.error = error
      } else if (t.state === 'working' && job.platform !== 'instagram') t.state = 'done'
      // Instagram still processing: stays 'working' and the next tick carries on.
      it.updated = Date.now()
    })
    worked.push({ id: job.id, platform: job.platform, result: error ? `failed: ${error}` : target.state })
  }
  return { checked: items.length, worked }
}
