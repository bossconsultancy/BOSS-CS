import { NextRequest, NextResponse } from 'next/server'
import { scheduleKeyOk, timerOk } from '@/lib/schedule/auth'
import { blobReady } from '@/lib/schedule/store'
import { runDue } from '@/lib/schedule/engine'
import { collectHour, collectResults } from '@/lib/schedule/results'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

// Called every few minutes by the timer (cron-job.org, and Vercel's daily cron as a backup),
// and by the Scheduler page while it's open. Posts whatever is due.
async function run(req: NextRequest) {
  if (!timerOk(req) && !scheduleKeyOk(req.headers.get('x-schedule-key'))) return NextResponse.json({ error: 'Not allowed' }, { status: 401 })
  if (!blobReady()) return NextResponse.json({ error: 'Storage isn’t set up' }, { status: 503 })
  try {
    const started = Date.now()
    const done = await runDue(200_000)
    // Four times a day the timer also saves the numbers for the Results page. Posting always comes first.
    if (timerOk(req) && collectHour() && Date.now() - started < 120_000) await collectResults(120_000).catch((e) => console.error('results:', e))
    return NextResponse.json(done)
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Run failed' }, { status: 500 })
  }
}

export const GET = run
export const POST = run
