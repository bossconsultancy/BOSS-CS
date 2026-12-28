import { NextRequest, NextResponse } from 'next/server'
import { requireKey } from '@/lib/schedule/auth'
import { mediaLink, mediaStream } from '@/lib/schedule/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** A short-lived download link for a scheduled photo or video; with raw=1, the file itself. */
export async function GET(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  const path = req.nextUrl.searchParams.get('path') || ''
  if (!path.startsWith('schedule/media/')) return NextResponse.json({ error: 'Bad path' }, { status: 400 })
  try {
    if (req.nextUrl.searchParams.get('raw')) {
      const body = await mediaStream(path)
      return body ? new NextResponse(body, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } }) : NextResponse.json({ error: 'The file is gone.' }, { status: 404 })
    }
    return NextResponse.json({ url: await mediaLink(path, 30) })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not make a link' }, { status: 500 })
  }
}
