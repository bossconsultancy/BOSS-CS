import { NextRequest, NextResponse } from 'next/server'
import { scheduleKeyOk, timerOk } from '@/lib/schedule/auth'
import { blobReady } from '@/lib/schedule/store'
import { runDue } from '@/lib/schedule/engine'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

// Called every few minutes by the timer (cron-job.org, and Vercel's daily cron as a backup),
// and by the Scheduler page while it's open. Posts whatever is due.
async function run(req: NextRequest) {
  if (!timerOk(req) && !scheduleKeyOk(req.headers.get('x-schedule-key'))) return NextResponse.json({ error: 'Not allowed' }, { status: 401 })
  if (!blobReady()) return NextResponse.json({ error: 'Storage isn’t set up' }, { status: 503 })
  try {
    return NextResponse.json(await runDue(200_000))
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Run failed' }, { status: 500 })
  }
}

export const GET = run
export const POST = run
