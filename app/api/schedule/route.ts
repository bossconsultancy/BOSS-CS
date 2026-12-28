import { NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { requireKey } from '@/lib/schedule/auth'
import { blobReady, deleteMedia, loadQueue, ScheduleError, unusedFiles, updateQueue } from '@/lib/schedule/store'
import { instagramAccounts, instagramStatus } from '@/lib/schedule/instagram'
import { facebookStatus } from '@/lib/schedule/facebook'
import { youtubeStatus } from '@/lib/schedule/youtube'
import { zernioOn, zernioStatus } from '@/lib/schedule/zernio'
import { tiktokStatus } from '@/lib/schedule/tiktok'
import type { MediaFile, Platform, PostOptions, ScheduleItem, ScheduleState, Target } from '@/lib/schedule/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const fail = (e: unknown) =>
  NextResponse.json({ error: e instanceof Error ? e.message : 'Something went wrong' }, { status: e instanceof ScheduleError ? e.status : 500 })

function notReady() {
  return NextResponse.json({ error: 'Storage isn’t set up (Vercel Blob).', setup: true }, { status: 503 })
}

// Zernio is the way that works for everyone; the direct sign-ins stay for apps that passed their audit.
const youtubeState = () => (zernioOn() || !process.env.GOOGLE_CLIENT_ID ? zernioStatus('youtube') : youtubeStatus())
const tiktokState = () => (zernioOn() || !process.env.TIKTOK_CLIENT_KEY ? zernioStatus('tiktok') : tiktokStatus())

/** Everything on the calendar, plus which accounts are connected. */
export async function GET(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  if (!blobReady()) return notReady()
  try {
    const [{ items }, instagram, facebook, youtube, tiktok] = await Promise.all([loadQueue(), instagramStatus(), facebookStatus(), youtubeState(), tiktokState()])
    const state: ScheduleState = { items: items.sort((a, b) => a.when - b.when), accounts: { instagram, facebook, youtube, tiktok } }
    return NextResponse.json(state)
  } catch (e) {
    return fail(e)
  }
}

interface CreateBody {
  title?: string
  when?: number
  caption?: string
  media?: MediaFile[]
  thumb?: string
  draft?: boolean
  account?: string
  options?: PostOptions
  /** Duplicating: files that already belong to another post. */
  reuse?: string[]
  targets?: { instagram?: { as?: Target['as'] }; facebook?: { as?: Target['as'] }; youtube?: { title?: string; privacy?: Target['privacy'] }; tiktok?: object; phone?: object }
}

function cleanMedia(list: unknown): MediaFile[] {
  if (!Array.isArray(list)) return []
  return list
    .filter((m): m is MediaFile => Boolean(m && typeof m.path === 'string' && m.path.startsWith('schedule/media/') && (m.type === 'image' || m.type === 'video')))
    .slice(0, 10)
    .map((m) => ({ path: m.path, type: m.type, bytes: typeof m.bytes === 'number' ? m.bytes : undefined, alt: typeof m.alt === 'string' && m.type === 'image' ? m.alt.slice(0, 900) : undefined }))
}

function names(list: unknown, max: number): string[] | undefined {
  if (!Array.isArray(list)) return undefined
  const clean = [...new Set(list.map((n) => String(n).trim().replace(/^@/, '').toLowerCase()).filter(Boolean))]
  const bad = clean.find((n) => !/^[a-z0-9._]{1,30}$/.test(n))
  if (bad) throw new ScheduleError(`“${bad}” isn’t an Instagram username.`, 400)
  if (clean.length > max) throw new ScheduleError(`Instagram allows up to ${max} here.`, 400)
  return clean.length ? clean : undefined
}

/** Keeps only the extras Instagram accepts for this kind of post. */
function cleanOptions(o: PostOptions | undefined, kind: Target['as']): PostOptions | undefined {
  if (!o || typeof o !== 'object') return undefined
  const story = kind === 'story'
  const reel = kind === 'reel'
  const trial = reel && o.trial === true
  const out: PostOptions = {
    collaborators: story || trial ? undefined : names(o.collaborators, 3),
    tags: names(o.tags, 20),
    firstComment: !story && typeof o.firstComment === 'string' && o.firstComment.trim() ? o.firstComment.trim().slice(0, 2200) : undefined,
    cover: reel && Number.isFinite(o.cover) && o.cover! > 0 ? Math.round(o.cover!) : undefined,
    location: !story && o.location === true ? true : undefined,
    aiLabel: o.aiLabel === true ? true : undefined,
    trial: trial || undefined,
    commentsOff: !story && o.commentsOff === true ? true : undefined,
  }
  return Object.values(out).some((v) => v !== undefined) ? out : undefined
}

export async function POST(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  if (!blobReady()) return notReady()
  const body = (await req.json().catch(() => ({}))) as { action?: string; id?: string; platform?: Platform; plain?: boolean } & CreateBody
  try {
    switch (body.action) {
      case 'create': {
        const media = cleanMedia(body.media)
        if (!media.length) throw new ScheduleError('Add a photo or video first.', 400)
        const when = Number(body.when)
        if (!Number.isFinite(when) || when < Date.now() - 5 * 60_000) throw new ScheduleError('Pick a time in the future.', 400)
        const hasVideo = media.some((m) => m.type === 'video')
        const t = body.targets || {}
        const targets: ScheduleItem['targets'] = {}
        const kind = (as?: Target['as']): Target['as'] => (as === 'story' ? 'story' : media.length === 1 && hasVideo ? 'reel' : 'post')
        if (t.instagram) targets.instagram = { state: 'waiting', as: kind(t.instagram.as) }
        if (t.facebook) targets.facebook = { state: 'waiting', as: kind(t.facebook.as) }
        if (t.youtube) {
          if (!hasVideo) throw new ScheduleError('YouTube Shorts needs a video.', 400)
          targets.youtube = { state: 'waiting', title: (t.youtube.title || body.title || '').slice(0, 100), privacy: t.youtube.privacy === 'unlisted' ? 'unlisted' : 'public' }
        }
        if (t.tiktok) {
          if (!hasVideo) throw new ScheduleError('TikTok needs a video.', 400)
          targets.tiktok = { state: 'waiting' }
        }
        if (t.phone) targets.phone = { state: 'waiting' }
        if (!Object.keys(targets).length) throw new ScheduleError('Choose where to post.', 400)
        // Fix the account now, so the post can't end up on another one later.
        let account: string | undefined
        let accountName: string | undefined
        if (targets.instagram || targets.facebook) {
          const all = await instagramAccounts().catch((e) => {
            if (body.account) throw e
            return []
          })
          const pick = body.account ? all.find((a) => a.id === body.account) : all[0]
          if (body.account && !pick) throw new ScheduleError('The site can’t post to that Instagram account. Refresh the page and choose again.', 400)
          account = pick?.id
          accountName = pick && !pick.main ? pick.username : undefined
        }
        const item: ScheduleItem = {
          id: randomBytes(8).toString('hex'),
          created: Date.now(),
          updated: Date.now(),
          title: (body.title || 'Untitled post').slice(0, 120),
          when,
          caption: (body.caption || '').slice(0, 5000),
          media,
          count: media.length,
          hasVideo,
          account,
          accountName,
          draft: body.draft === true ? true : undefined,
          options: cleanOptions(body.options, targets.instagram?.as || targets.facebook?.as || kind()),
          thumb: typeof body.thumb === 'string' && body.thumb.startsWith('data:image/') && body.thumb.length < 80_000 ? body.thumb : undefined,
          targets,
        }
        // Tidy up: posts that finished more than 45 days ago leave the calendar (and storage).
        const reuse = Array.isArray(body.reuse) ? body.reuse : []
        const old = await updateQueue((list) => {
          // Checked together with the save: the original may have been removed while the form was open.
          if (unusedFiles(list, media.map((m) => m.path).filter((p) => reuse.includes(p))).length) throw new ScheduleError('The original post was removed, and its files with it. Add the photo or video again.', 409)
          const cutoff = Date.now() - 45 * 24 * 3600_000
          const gone = list.filter((x) => !x.draft && x.when < cutoff && Object.values(x.targets).every((t) => t && t.state !== 'waiting' && t.state !== 'working'))
          for (const g of gone) list.splice(list.indexOf(g), 1)
          list.push(item)
          return unusedFiles(list, gone.flatMap((g) => g.media.map((m) => m.path)))
        })
        await deleteMedia(old)
        return NextResponse.json({ item })
      }

      case 'update': {
        const item = await updateQueue((list) => {
          const it = list.find((x) => x.id === body.id)
          if (!it) throw new ScheduleError('That post is no longer on the calendar.', 404)
          const started = Object.entries(it.targets).some(([p, t]) => p !== 'phone' && t && t.state !== 'waiting' && t.state !== 'failed')
          if (started && (body.when !== undefined || body.caption !== undefined)) throw new ScheduleError('This post has already started going out, so it can’t be changed.', 409)
          if (body.when !== undefined) {
            const w = Number(body.when)
            if (!Number.isFinite(w)) throw new ScheduleError('That time doesn’t look right.', 400)
            it.when = w
          }
          if (body.caption !== undefined) it.caption = String(body.caption).slice(0, 5000)
          if (body.title !== undefined) it.title = String(body.title).slice(0, 120)
          it.updated = Date.now()
          return it
        })
        return NextResponse.json({ item })
      }

      case 'approve': {
        const item = await updateQueue((list) => {
          const it = list.find((x) => x.id === body.id)
          if (!it) throw new ScheduleError('That post is no longer on the calendar.', 404)
          if (it.when < Date.now() - 60_000) throw new ScheduleError('Its time has passed. Pick a new time first.', 400)
          it.draft = undefined
          it.updated = Date.now()
          return it
        })
        return NextResponse.json({ item })
      }

      case 'retry': {
        const p = body.platform
        const item = await updateQueue((list) => {
          const it = list.find((x) => x.id === body.id)
          const t = p ? it?.targets[p] : undefined
          if (!it || !t || t.state !== 'failed') throw new ScheduleError('Nothing to retry.', 404)
          if (!it.media.length) throw new ScheduleError('The files were already cleared. Schedule it again.', 409)
          if (body.plain) it.options = undefined
          it.targets[p!] = { state: 'waiting', as: t.as, title: t.title, privacy: t.privacy }
          if (it.when < Date.now()) it.when = Date.now()
          it.updated = Date.now()
          return it
        })
        return NextResponse.json({ item })
      }

      case 'phoneDone': {
        const item = await updateQueue((list) => {
          const it = list.find((x) => x.id === body.id)
          if (!it?.targets.phone) throw new ScheduleError('Not found.', 404)
          it.targets.phone.state = it.targets.phone.state === 'done' ? 'waiting' : 'done'
          it.targets.phone.at = Date.now()
          it.updated = Date.now()
          return it
        })
        return NextResponse.json({ item })
      }

      case 'delete': {
        const removed = await updateQueue((list) => {
          const i = list.findIndex((x) => x.id === body.id)
          if (i < 0) return []
          const [it] = list.splice(i, 1)
          return unusedFiles(list, it.media.map((m) => m.path))
        })
        await deleteMedia(removed)
        return NextResponse.json({ ok: true })
      }

      default:
        throw new ScheduleError('Unknown action.', 400)
    }
  } catch (e) {
    return fail(e)
  }
}
