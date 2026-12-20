import 'server-only'
import { createHmac, timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'

// Posting to the BOSS accounts is protected by its own password (SCHEDULE_PASSWORD),
// because the rest of the site may be open to anyone with the link.

function same(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function scheduleKeyOk(given: string | null | undefined): boolean {
  const pw = process.env.SCHEDULE_PASSWORD
  return Boolean(pw && given && same(given, pw))
}

/** Returns an error response unless the request carries the scheduler password. */
export function requireKey(req: NextRequest): NextResponse | null {
  if (!process.env.SCHEDULE_PASSWORD)
    return NextResponse.json({ error: 'The scheduler needs a password first: add SCHEDULE_PASSWORD in Vercel → Settings → Environment Variables, then redeploy.', setup: true }, { status: 503 })
  if (!scheduleKeyOk(req.headers.get('x-schedule-key'))) return NextResponse.json({ error: 'Wrong scheduler password.', needKey: true }, { status: 401 })
  return null
}

/** The timer (Vercel cron or cron-job.org) proves itself with CRON_SECRET. */
export function timerOk(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const bearer = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  const q = req.nextUrl.searchParams.get('secret') || ''
  return same(bearer, secret) || same(q, secret)
}

/** Signed "state" for the YouTube/TikTok sign-in round trip. */
export function signState(platform: string): string {
  const t = Date.now().toString(36)
  const sig = createHmac('sha256', process.env.SCHEDULE_PASSWORD || 'x').update(`${platform}.${t}`).digest('base64url').slice(0, 24)
  return `${t}.${sig}`
}

export function checkState(platform: string, state: string | null): boolean {
  if (!state || !process.env.SCHEDULE_PASSWORD) return false
  const [t, sig] = state.split('.')
  if (!t || !sig || Date.now() - parseInt(t, 36) > 15 * 60_000) return false
  const want = createHmac('sha256', process.env.SCHEDULE_PASSWORD).update(`${platform}.${t}`).digest('base64url').slice(0, 24)
  return same(sig, want)
}

export function siteOrigin(req: NextRequest): string {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, '')
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || req.nextUrl.host
  const proto = req.headers.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}
