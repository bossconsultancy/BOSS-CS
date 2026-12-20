import 'server-only'
import type { AccountStatus, ScheduleItem, Target } from './types'
import { loadSecret, mediaBytes, saveSecret } from './store'

// TikTok Content Posting API, "Upload" mode: at the post time the video lands in the BOSS TikTok
// inbox as a draft, and you finish and post it in the TikTok app. (Posting straight to the profile
// stays private-only until TikTok audits the app, so the draft route is the one that works today.)
//   TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET  from developers.tiktok.com (Login Kit + Content Posting API)
// Sign-in tokens are kept in private storage (schedule/secrets/tiktok.json) and refreshed as needed.

type Saved = { access_token: string; refresh_token: string; expires_at: number; open_id: string; name?: string }

const creds = () => ({ key: process.env.TIKTOK_CLIENT_KEY || '', secret: process.env.TIKTOK_CLIENT_SECRET || '' })

export function tiktokAuthUrl(redirect: string, state: string) {
  const q = new URLSearchParams({ client_key: creds().key, scope: 'user.info.basic,video.upload', response_type: 'code', redirect_uri: redirect, state })
  return `https://www.tiktok.com/v2/auth/authorize/?${q}`
}

async function token(params: Record<string, string>): Promise<Saved> {
  const { key, secret } = creds()
  const res = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: key, client_secret: secret, ...params }),
    cache: 'no-store',
  })
  const j = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; open_id?: string; error?: string; error_description?: string }
  if (!res.ok || !j.access_token) throw new Error(j.error_description || j.error || 'TikTok sign-in failed')
  return { access_token: j.access_token, refresh_token: j.refresh_token || '', expires_at: Date.now() + (j.expires_in || 86400) * 1000, open_id: j.open_id || '' }
}

async function displayName(access: string) {
  const res = await fetch('https://open.tiktokapis.com/v2/user/info/?fields=display_name', { headers: { Authorization: `Bearer ${access}` }, cache: 'no-store' })
  const j = (await res.json().catch(() => ({}))) as { data?: { user?: { display_name?: string } } }
  return j.data?.user?.display_name
}

export async function tiktokFinishConnect(code: string, redirect: string) {
  const t = await token({ code, grant_type: 'authorization_code', redirect_uri: redirect })
  await saveSecret('tiktok', { ...t, name: await displayName(t.access_token) })
}

async function access(): Promise<string> {
  const saved = await loadSecret<Saved>('tiktok')
  if (!saved?.refresh_token) throw new Error('TikTok isn’t connected yet.')
  if (saved.expires_at - Date.now() > 10 * 60_000) return saved.access_token
  try {
    const fresh = await token({ grant_type: 'refresh_token', refresh_token: saved.refresh_token })
    await saveSecret('tiktok', { ...saved, ...fresh, refresh_token: fresh.refresh_token || saved.refresh_token })
    return fresh.access_token
  } catch {
    throw new Error('TikTok sign-in has expired. Press Connect TikTok again.')
  }
}

export async function tiktokStatus(): Promise<AccountStatus> {
  const { key, secret } = creds()
  const missing = [!key && 'TIKTOK_CLIENT_KEY', !secret && 'TIKTOK_CLIENT_SECRET'].filter(Boolean) as string[]
  if (missing.length) return { ready: false, missing }
  const saved = await loadSecret<Saved>('tiktok')
  if (!saved?.refresh_token) return { ready: false, problem: 'Not connected yet' }
  return { ready: true, name: saved.name || 'Connected' }
}

const MB = 1024 * 1024

/** Send the video to the TikTok inbox as a draft. */
export async function stepTiktok(item: ScheduleItem, t: Target): Promise<void> {
  const video = item.media.find((m) => m.type === 'video')
  if (!video) throw new Error('TikTok needs a video.')
  const bearer = await access()
  const { buf, type } = await mediaBytes(video.path)
  const size = buf.length
  // TikTok's rules: chunks of 5–64 MB, a file under 5 MB goes in one piece, the last chunk takes the remainder.
  const chunk = size <= 64 * MB ? size : 10 * MB
  const count = Math.max(1, Math.floor(size / chunk))
  const init = await fetch('https://open.tiktokapis.com/v2/post/publish/inbox/video/init/', {
    method: 'POST',
    headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunk, total_chunk_count: count } }),
    cache: 'no-store',
  })
  const j = (await init.json().catch(() => ({}))) as { data?: { publish_id?: string; upload_url?: string }; error?: { code?: string; message?: string } }
  if (!init.ok || !j.data?.upload_url) throw new Error(j.error?.message || j.error?.code || `TikTok refused the upload (${init.status})`)
  for (let i = 0; i < count; i++) {
    const from = i * chunk
    const to = i === count - 1 ? size : from + chunk
    const res = await fetch(j.data.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': type, 'Content-Length': String(to - from), 'Content-Range': `bytes ${from}-${to - 1}/${size}` },
      body: new Uint8Array(buf.subarray(from, to)),
      cache: 'no-store',
    })
    if (!res.ok && res.status !== 206) throw new Error(`TikTok upload stopped at part ${i + 1} (${res.status})`)
  }
  t.remoteId = j.data.publish_id
  t.at = Date.now()
  t.state = 'sent'
}
