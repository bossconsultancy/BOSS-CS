import 'server-only'
import type { AccountStatus, ScheduleItem, Target } from './types'
import { addNote, findPage, findPages, graph, tokenProblem, type MetaPage as Page } from './instagram'
import { mediaBytes, mediaLink } from './store'

// "Share to Facebook". Instagram's own switch only works for posts made inside the Instagram app,
// so the scheduler shares the same photos, reel or story to the BOSS Page itself.
// It uses the same META_ACCESS_TOKEN as Instagram; the token needs the pages_manage_posts permission.

const UPLOAD = process.env.META_GRAPH_BASE || 'https://rupload.facebook.com'

export async function facebookStatus(): Promise<AccountStatus> {
  if (!process.env.META_ACCESS_TOKEN) return { ready: false, missing: ['META_ACCESS_TOKEN'] }
  const wrong = tokenProblem()
  if (wrong) return { ready: false, problem: wrong }
  try {
    return { ready: true, name: (await findPages()).map((p) => p.name).join(', ') }
  } catch (e) {
    return { ready: false, problem: e instanceof Error ? e.message : 'Could not reach Facebook' }
  }
}

async function uploadPhoto(page: Page, path: string, alt?: string): Promise<string> {
  const url = await mediaLink(path)
  return (await graph<{ id: string }>(`${page.id}/photos`, { url, published: false, alt_text_custom: alt }, 'POST', page.token)).id
}

/** Reels and video stories: start, send the file, publish. Returns the video id. */
async function sendVideo(page: Page, edge: 'video_reels' | 'video_stories', path: string, extra: Record<string, string>): Promise<{ id: string; post?: string }> {
  const { video_id } = await graph<{ video_id: string }>(`${page.id}/${edge}`, { upload_phase: 'start' }, 'POST', page.token)
  const { buf } = await mediaBytes(path)
  const version = process.env.META_GRAPH_VERSION || 'v24.0'
  const res = await fetch(`${UPLOAD}/video-upload/${version}/${video_id}`, {
    method: 'POST',
    headers: { Authorization: `OAuth ${page.token}`, offset: '0', file_size: String(buf.length) },
    body: new Uint8Array(buf),
  })
  const up = (await res.json().catch(() => ({}))) as { success?: boolean; debug_info?: { message?: string }; error?: { message?: string } }
  if (!res.ok || !up.success) throw new Error(up.error?.message || up.debug_info?.message || `Facebook didn’t accept the video (${res.status}).`)
  const fin = await graph<{ post_id?: string }>(`${page.id}/${edge}`, { upload_phase: 'finish', video_id, ...extra }, 'POST', page.token)
  return { id: video_id, post: fin.post_id }
}

async function comment(page: Page, id: string, item: ScheduleItem, t: Target) {
  if (!item.options?.firstComment) return
  await graph(`${id}/comments`, { message: item.options.firstComment }, 'POST', page.token).catch((e) => addNote(t, `First comment didn’t work: ${e.message}`))
}

function finished(t: Target, id: string, link?: string) {
  t.remoteId = id
  t.link = link
  t.state = 'done'
  t.at = Date.now()
}

type Phase = { status?: string; error?: { message?: string } }

/** Moves one Facebook share forward. A reel needs a few calls while Facebook processes it; the rest finish in one. */
export async function stepFacebook(item: ScheduleItem, t: Target): Promise<void> {
  const page = await findPage(item.account)
  const media = item.media.slice(0, 10)
  if (!media.length) throw new Error('Nothing to post.')
  const as = t.as || (media[0].type === 'video' ? 'reel' : 'post')

  if (as === 'story') {
    if (media[0].type === 'video') {
      const v = await sendVideo(page, 'video_stories', media[0].path, {})
      return finished(t, v.post || v.id)
    }
    const photo_id = await uploadPhoto(page, media[0].path)
    const r = await graph<{ post_id?: string }>(`${page.id}/photo_stories`, { photo_id }, 'POST', page.token)
    return finished(t, r.post_id || photo_id)
  }

  if (media.length === 1 && media[0].type === 'video') {
    if (!t.containers?.length) {
      const v = await sendVideo(page, 'video_reels', media[0].path, { video_state: 'PUBLISHED', description: item.caption })
      // Already handed over: from here we only check on it, so it can never be posted twice.
      t.containers = [v.id]
      t.at = Date.now()
      return
    }
    const id = t.containers[0]
    const { status } = await graph<{ status?: { video_status?: string; processing_phase?: Phase; publishing_phase?: Phase } }>(id, { fields: 'status' }, 'GET', page.token)
    const bad = [status?.processing_phase, status?.publishing_phase].find((p) => p?.status === 'error')
    if (bad || status?.video_status === 'error') throw new Error(bad?.error?.message || 'Facebook couldn’t process this video. Reels must be 3 to 90 seconds, vertical 9:16.')
    if (status?.publishing_phase?.status === 'complete') {
      finished(t, id, `https://www.facebook.com/reel/${id}`)
      return comment(page, id, item, t)
    }
    if (t.at && Date.now() - t.at > 3 * 3600_000) throw new Error('Facebook is still processing this reel. Look on the Page before pressing Try again.')
    return
  }

  if (media.some((m) => m.type === 'video')) throw new Error('Facebook carousels can only hold photos.')
  if (media.length === 1) {
    const url = await mediaLink(media[0].path)
    const r = await graph<{ id: string; post_id?: string }>(`${page.id}/photos`, { url, caption: item.caption, published: true, alt_text_custom: media[0].alt }, 'POST', page.token)
    finished(t, r.post_id || r.id, `https://www.facebook.com/${r.post_id || r.id}`)
    return comment(page, r.post_id || r.id, item, t)
  }
  const ids: string[] = []
  for (const m of media) ids.push(await uploadPhoto(page, m.path, m.alt))
  const params: Record<string, string> = { message: item.caption }
  ids.forEach((id, i) => (params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id })))
  const r = await graph<{ id: string }>(`${page.id}/feed`, params, 'POST', page.token)
  finished(t, r.id, `https://www.facebook.com/${r.id}`)
  await comment(page, r.id, item, t)
}
