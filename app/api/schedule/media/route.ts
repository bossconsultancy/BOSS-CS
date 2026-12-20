import { NextRequest, NextResponse } from 'next/server'
import { requireKey } from '@/lib/schedule/auth'
import { mediaLink } from '@/lib/schedule/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** A short-lived download link for a scheduled photo or video (for saving it to your phone). */
export async function GET(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  const path = req.nextUrl.searchParams.get('path') || ''
  if (!path.startsWith('schedule/media/')) return NextResponse.json({ error: 'Bad path' }, { status: 400 })
  try {
    return NextResponse.json({ url: await mediaLink(path, 30) })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not make a link' }, { status: 500 })
  }
}
