import { NextRequest, NextResponse } from 'next/server'
import { requireKey } from '@/lib/schedule/auth'
import { loadReports, writeReport } from '@/lib/schedule/expert'
import { ScheduleError } from '@/lib/schedule/store'
import { textProvider } from '@/lib/social/openai'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 90

const fail = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : 'Something went wrong' }, { status: e instanceof ScheduleError ? e.status : 502 })

/** The saved reports, by account ("all" for everything together). */
export async function GET(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  return loadReports().then((reports) => NextResponse.json({ reports, ai: Boolean(textProvider()) }), fail)
}

/** Writes a new report (one small AI call). */
export async function POST(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  const { acct } = await req.json().catch(() => ({ acct: '' }))
  if (!textProvider()) return NextResponse.json({ error: 'The AI isn’t switched on.' }, { status: 503 })
  return writeReport(typeof acct === 'string' ? acct : '').then((report) => NextResponse.json({ report }), fail)
}
