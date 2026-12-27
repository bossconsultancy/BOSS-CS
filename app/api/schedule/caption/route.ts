import { NextRequest, NextResponse } from 'next/server'
import { requireKey } from '@/lib/schedule/auth'
import { writeCaption, type CaptionLang } from '@/lib/schedule/caption'
import { friendlyError } from '@/lib/social/openai'
import { rateLimit } from '@/lib/social/limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** Small copies of the pictures (or video frames) and the reel's sound come in; title and caption go out. */
export async function POST(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  if (!process.env.OPENAI_API_KEY && process.env.MOCK_OPENAI !== '1') return NextResponse.json({ error: 'The AI writer needs OPENAI_API_KEY in Vercel.' }, { status: 503 })
  const limited = rateLimit(req, 'text')
  if (limited) return limited
  try {
    const f = await req.formData()
    const pictures = f.getAll('image').filter((x): x is File => x instanceof File && x.type === 'image/jpeg').slice(0, 5)
    if (!pictures.length) return NextResponse.json({ error: 'Add a photo or video first.' }, { status: 400 })
    const images = await Promise.all(pictures.map(async (p) => `data:image/jpeg;base64,${Buffer.from(await p.arrayBuffer()).toString('base64')}`))
    const sound = f.get('audio')
    const lang = String(f.get('lang'))
    return NextResponse.json(
      await writeCaption({
        images,
        audio: sound instanceof File && sound.size > 1000 ? sound : undefined,
        video: f.get('video') === '1',
        lang: (['en', 'ta', 'both'].includes(lang) ? lang : 'en') as CaptionLang,
        hint: String(f.get('hint') || ''),
      })
    )
  } catch (e) {
    const { message, status } = friendlyError(e, 'Couldn’t write the caption')
    return NextResponse.json({ error: message }, { status })
  }
}
