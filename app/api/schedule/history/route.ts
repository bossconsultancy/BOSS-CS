import { NextRequest, NextResponse } from 'next/server'
import { requireKey } from '@/lib/schedule/auth'
import { loadHistory } from '@/lib/schedule/history'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** What's already on Instagram between two moments (ms), at most about four months at once. */
export async function GET(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  const from = Number(req.nextUrl.searchParams.get('from'))
  const to = Math.min(Number(req.nextUrl.searchParams.get('to')), Date.now())
  if (!(from > 0) || !(to > 0) || to - from > 125 * 86_400_000) return NextResponse.json({ error: 'Bad dates' }, { status: 400 })
  if (to <= from) return NextResponse.json({ items: [], missing: [] })
  try {
    return NextResponse.json(await loadHistory(from, to))
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Instagram didn’t answer' }, { status: 502 })
  }
}
