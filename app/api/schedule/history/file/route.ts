import { NextRequest, NextResponse } from 'next/server'
import { requireKey } from '@/lib/schedule/auth'
import { historyFiles } from '@/lib/schedule/history'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** One file of a post that's on Instagram, passed straight on to the browser. x-count says how many there are. */
export async function GET(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  const q = req.nextUrl.searchParams
  const id = q.get('id') || ''
  const n = Number(q.get('n') || 0)
  if (!/^\d+$/.test(id)) return NextResponse.json({ error: 'Bad post' }, { status: 400 })
  try {
    const files = await historyFiles(id, q.get('account') || undefined)
    const f = files[n]
    if (!f) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const res = await fetch(f.url, { cache: 'no-store' })
    if (!res.ok || !res.body) throw new Error('Instagram didn’t send the file.')
    return new NextResponse(res.body, { headers: { 'Content-Type': f.type === 'video' ? 'video/mp4' : 'image/jpeg', 'x-count': String(files.length), 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Instagram didn’t answer' }, { status: 502 })
  }
}
