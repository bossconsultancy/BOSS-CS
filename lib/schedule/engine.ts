import 'server-only'
import type { Platform, ScheduleItem, Target } from './types'
import { deleteMedia, loadQueue, unusedFiles, updateQueue } from './store'
import { stepInstagram } from './instagram'
import { stepFacebook } from './facebook'
import { stepYoutube } from './youtube'
import { stepTiktok } from './tiktok'
import { stepZernio, zernioOn } from './zernio'

// One timer tick: find what's due, claim it (so two ticks never post the same thing),
// do the work, and write the result back. Drafts are never due.

const LOCK_MS = 5 * 60_000
const YOUTUBE_EARLY_MS = 7 * 24 * 3600_000 // upload Shorts up to a week ahead; YouTube publishes them on time
const KEEP_FILES_MS = 7 * 24 * 3600_000 // files are cleared a week after posting (free storage is 1 GB)

type Auto = Exclude<Platform, 'phone'>
type Job = { id: string; platform: Auto }

const ORDER: Record<Auto, number> = { instagram: 0, facebook: 1, youtube: 2, tiktok: 3 }

/** Still marked "working" with no lock and nothing to resume: the site stopped halfway through. */
function interrupted(p: Platform, t: Target, now: number): boolean {
  if (t.state !== 'working' || (t.lockUntil && t.lockUntil > now)) return false
  return p !== 'instagram' && p !== 'phone' && !t.containers?.length
}

function due(item: ScheduleItem, p: Platform, t: Target, now: number): boolean {
  if (p === 'phone' || item.draft) return false
  if (t.lockUntil && t.lockUntil > now) return false
  const time = item.when <= now + 30_000
  if (p === 'instagram') return (t.state === 'waiting' || t.state === 'working') && time
  if (p === 'facebook') {
    // It's a share of the Instagram post, so it follows once that one is up.
    if (item.targets.instagram && item.targets.instagram.state !== 'done') return false
    return time && (t.state === 'waiting' || (t.state === 'working' && Boolean(t.containers?.length)))
  }
  if ((p === 'youtube' || p === 'tiktok') && (zernioOn() || t.containers?.length)) return time && (t.state === 'waiting' || (t.state === 'working' && Boolean(t.containers?.length)))
  if (p === 'youtube') return t.state === 'waiting' && item.when - now <= YOUTUBE_EARLY_MS
  if (p === 'tiktok') return t.state === 'waiting' && time
  return false
}

const posted = (t: Target) => t.state === 'done'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const targetsOf = (it: ScheduleItem) => Object.entries(it.targets) as [Platform, Target][]

const filesDone = (it: ScheduleItem, now: number) =>
  it.media.length > 0 && !it.draft && it.when < now - KEEP_FILES_MS && targetsOf(it).every(([, t]) => t.state === 'done' || t.state === 'sent')

async function tidy(items: ScheduleItem[], now: number) {
  const stuck = items.some((it) => targetsOf(it).some(([p, t]) => interrupted(p, t, now)))
  if (!stuck && !items.some((it) => filesDone(it, now))) return
  const gone = await updateQueue((list) => {
    const paths: string[] = []
    for (const it of list) {
      for (const [p, t] of targetsOf(it))
        if (interrupted(p, t, now)) {
          t.state = 'failed'
          t.error = 'This was interrupted. Check the account first, then press Try again if it isn’t there.'
          t.lockUntil = undefined
        }
      if (filesDone(it, now)) {
        paths.push(...it.media.map((m) => m.path))
        it.media = []
      }
    }
    return unusedFiles(list, paths)
  })
  await deleteMedia(gone)
}

/** Saves how far a post has got: for the progress bar, and so another run can carry on from here. */
async function saveProgress(job: Job, target: Target) {
  await updateQueue((list) => {
    const t = list.find((x) => x.id === job.id)?.targets[job.platform]
    if (t) Object.assign(t, target, { lockUntil: Date.now() + LOCK_MS })
  }).catch(() => {}) // only progress: the final save still follows
}

export async function runDue(budgetMs = 200_000): Promise<{ checked: number; worked: { id: string; platform: string; result: string }[] }> {
  const started = Date.now()
  const { items } = await loadQueue()
  const now = Date.now()
  await tidy(items, now)

  const jobs: Job[] = []
  for (const it of items) {
    const igDue = it.targets.instagram && due(it, 'instagram', it.targets.instagram, now)
    for (const [p, t] of targetsOf(it)) {
      // A Facebook share is queued behind its Instagram post; claiming it checks that one went up.
      const behind = p === 'facebook' && igDue && t.state === 'waiting'
      if (behind || due(it, p, t, now)) jobs.push({ id: it.id, platform: p as Auto })
    }
  }
  jobs.sort((a, b) => ORDER[a.platform] - ORDER[b.platform])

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
      const p = job.platform
      const relay = (p === 'youtube' || p === 'tiktok') && (zernioOn() || Boolean(target.containers?.length))
      if (p === 'instagram' || p === 'facebook' || relay) {
        const step = p === 'instagram' ? stepInstagram : p === 'facebook' ? stepFacebook : (it: ScheduleItem, t: Target) => stepZernio(p as 'youtube' | 'tiktok', it, t)
        // Keep stepping while there's time: send the files, wait for processing, publish.
        while (!posted(target) && Date.now() - started < budgetMs) {
          const before = JSON.stringify(target)
          await step(item, target)
          if (posted(target)) break
          if (JSON.stringify(target) === before) await sleep(5000) // still processing
          else await saveProgress(job, target)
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
      } else if (t.state === 'working' && (job.platform === 'youtube' || job.platform === 'tiktok') && !t.containers?.length) t.state = 'done'
      // Still processing: stays 'working' and the next tick carries on.
      it.updated = Date.now()
    })
    worked.push({ id: job.id, platform: job.platform, result: error ? `failed: ${error}` : target.state })
  }
  return { checked: items.length, worked }
}
