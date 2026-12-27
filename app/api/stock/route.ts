import { NextRequest, NextResponse } from 'next/server'
import { rateLimit } from '@/lib/social/limit'
import { browse, findFaces, findStock, stockReady, useStock } from '@/lib/social/stock'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({ ready: stockReady() })
}

/** Free stock photos: find one for a post, search, use one, or locate the faces in a picture. */
export async function POST(request: NextRequest) {
  const limited = rateLimit(request, 'photo')
  if (limited) return limited
  const b = await request.json().catch(() => ({}))
  try {
    if (b.action === 'faces') {
      if (typeof b.image !== 'string' || !b.image.startsWith('data:image/') || b.image.length > 2_000_000) return NextResponse.json({ error: 'Bad picture' }, { status: 400 })
      return NextResponse.json({ faces: await findFaces(b.image) })
    }
    if (!stockReady()) return NextResponse.json({ error: 'Free photos aren’t switched on yet. Add PIXABAY_API_KEY in Vercel.' }, { status: 503 })
    if (b.action === 'search') return NextResponse.json({ photos: await browse(String(b.q || '').trim() || 'south asian family') })
    if (b.action === 'use' && /^b?\d{1,12}$/.test(String(b.id))) return NextResponse.json({ photo: await useStock(String(b.id)) })
    if (b.action === 'find' && b.post) return NextResponse.json({ photo: await findStock(b.post, (Array.isArray(b.exclude) ? b.exclude : []).map(String).slice(0, 200)) })
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  } catch (e) {
    console.error('stock error:', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : 'The photo search failed' }, { status: 502 })
  }
}
