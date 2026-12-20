import 'server-only'
import type { AccountStatus, ScheduleItem, Target } from './types'
import { loadSecret, mediaBytes, saveSecret } from './store'

// YouTube Data API v3. The site uploads the Short as soon as it's in reach and, when the post time
// is still ahead, hands YouTube the time (status.publishAt) so YouTube itself publishes it on time.
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET  from a Google Cloud OAuth client (type: Web application)
// The refresh token from "Connect YouTube" is kept in private storage (schedule/secrets/youtube.json).

const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly']

type Saved = { refresh_token: string; channel?: string }

const creds = () => ({ id: process.env.GOOGLE_CLIENT_ID || '', secret: process.env.GOOGLE_CLIENT_SECRET || '' })

export function youtubeAuthUrl(redirect: string, state: string) {
  const q = new URLSearchParams({
    client_id: creds().id,
    redirect_uri: redirect,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`
}

async function token(params: Record<string, string>) {
  const { id, secret } = creds()
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: id, client_secret: secret, ...params }),
    cache: 'no-store',
  })
  const json = (await res.json()) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string }
  if (!res.ok || !json.access_token) {
    if (json.error === 'invalid_grant') throw new Error('YouTube sign-in has expired. Press Connect YouTube again.')
    throw new Error(json.error_description || json.error || 'Google sign-in failed')
  }
  return json
}

async function channelName(access: string) {
  const res = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: `Bearer ${access}` }, cache: 'no-store' })
  const json = (await res.json().catch(() => ({}))) as { items?: { snippet?: { title?: string } }[] }
  return json.items?.[0]?.snippet?.title
}

export async function youtubeFinishConnect(code: string, redirect: string) {
  const t = await token({ code, grant_type: 'authorization_code', redirect_uri: redirect })
  const old = await loadSecret<Saved>('youtube')
  const refresh = t.refresh_token || old?.refresh_token
  if (!refresh) throw new Error('Google didn’t return a long-term sign-in. Remove the app’s access in your Google account and connect again.')
  await saveSecret('youtube', { refresh_token: refresh, channel: await channelName(t.access_token!) } satisfies Saved)
}

async function access(): Promise<string> {
  const saved = await loadSecret<Saved>('youtube')
  if (!saved?.refresh_token) throw new Error('YouTube isn’t connected yet.')
  return (await token({ refresh_token: saved.refresh_token, grant_type: 'refresh_token' })).access_token!
}

export async function youtubeStatus(): Promise<AccountStatus> {
  const { id, secret } = creds()
  const missing = [!id && 'GOOGLE_CLIENT_ID', !secret && 'GOOGLE_CLIENT_SECRET'].filter(Boolean) as string[]
  if (missing.length) return { ready: false, missing }
  const saved = await loadSecret<Saved>('youtube')
  if (!saved?.refresh_token) return { ready: false, problem: 'Not connected yet' }
  return { ready: true, name: saved.channel || 'Connected' }
}

/** Upload the Short. YouTube takes care of the timing when publishAt is set. */
export async function stepYoutube(item: ScheduleItem, t: Target): Promise<void> {
  const video = item.media.find((m) => m.type === 'video')
  if (!video) throw new Error('YouTube Shorts needs a video.')
  const bearer = await access()
  const { buf, type } = await mediaBytes(video.path)
  const later = item.when > Date.now() + 10 * 60_000
  const title = (t.title || item.title || 'BOSS Consultancy Services').replace(/[<>]/g, '').slice(0, 100)
  const description = item.caption.replace(/[<>]/g, '').slice(0, 4900)
  const meta = {
    snippet: { title, description, categoryId: '22' },
    status: {
      privacyStatus: later ? 'private' : t.privacy || 'public',
      ...(later ? { publishAt: new Date(item.when).toISOString() } : {}),
      selfDeclaredMadeForKids: false,
    },
  }
  const start = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${bearer}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(buf.length),
      'X-Upload-Content-Type': type,
    },
    body: JSON.stringify(meta),
    cache: 'no-store',
  })
  const where = start.headers.get('location')
  if (!start.ok || !where) {
    const j = (await start.json().catch(() => ({}))) as { error?: { message?: string } }
    throw new Error(j.error?.message || `YouTube refused the upload (${start.status})`)
  }
  const up = await fetch(where, { method: 'PUT', headers: { 'Content-Type': type, 'Content-Length': String(buf.length) }, body: new Uint8Array(buf), cache: 'no-store' })
  const done = (await up.json().catch(() => ({}))) as { id?: string; error?: { message?: string } }
  if (!up.ok || !done.id) throw new Error(done.error?.message || `YouTube upload failed (${up.status})`)
  t.remoteId = done.id
  t.link = `https://youtube.com/shorts/${done.id}`
  t.at = Date.now()
  // Scheduled on YouTube → 'sent'; published right away → 'done'.
  t.state = later ? 'sent' : 'done'
}
