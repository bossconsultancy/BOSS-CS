import { NextRequest, NextResponse } from 'next/server'
import { requireKey } from '@/lib/schedule/auth'
import { collectResults, loadResults } from '@/lib/schedule/results'
import { blobReady } from '@/lib/schedule/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const fail = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : 'Something went wrong' }, { status: 502 })

/** What's saved so far. */
export async function GET(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  if (!blobReady()) return NextResponse.json({ error: 'Storage isn’t set up (Vercel Blob).', setup: true }, { status: 503 })
  return loadResults().then((r) => NextResponse.json(r), fail)
}

/** Ask Instagram now (at most every 10 minutes when pressed, every 6 hours by itself). */
export async function POST(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  const { force } = await req.json().catch(() => ({ force: false }))
  return collectResults(240_000, force === true).then((r) => NextResponse.json(r), fail)
}
