import { NextRequest, NextResponse } from 'next/server'
import { requireKey } from '@/lib/schedule/auth'
import { answer, hideComment, loadInbox, markDone, savedFacts, saveFacts } from '@/lib/schedule/inbox'
import { draftReplies, type Ask } from '@/lib/schedule/reply'
import { blobReady, ScheduleError } from '@/lib/schedule/store'
import { textProvider } from '@/lib/social/openai'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const fail = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : 'Something went wrong' }, { status: e instanceof ScheduleError ? e.status : 502 })

export async function GET(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  if (!blobReady()) return NextResponse.json({ error: 'Storage isn’t set up (Vercel Blob).', setup: true }, { status: 503 })
  return loadInbox().then((r) => NextResponse.json(r), fail)
}

export async function POST(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  const b = await req.json().catch(() => ({}))
  const s = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : '')
  try {
    switch (b.action) {
      case 'draft': {
        if (!textProvider()) throw new ScheduleError('The AI isn’t switched on.', 503)
        const list = (Array.isArray(b.threads) ? b.threads : []).filter((t: Ask) => t && typeof t.id === 'string' && Array.isArray(t.lines) && t.lines.every((l) => l && typeof l.text === 'string')) as Ask[]
        return NextResponse.json({ drafts: list.length ? await draftReplies(list, await savedFacts(), s('note')) : [] })
      }
      case 'answer':
        await answer({ id: s('id'), kind: s('kind'), place: s('place'), page: s('page'), to: s('to') || undefined, text: s('text') })
        return NextResponse.json({ ok: true })
      case 'hide':
        await hideComment({ id: s('id'), place: s('place'), page: s('page'), hide: b.hide !== false })
        return NextResponse.json({ ok: true })
      case 'done':
        await markDone(s('id'), b.done !== false)
        return NextResponse.json({ ok: true })
      case 'facts':
        await saveFacts(s('facts'))
        return NextResponse.json({ ok: true })
    }
    throw new ScheduleError('Unknown action', 400)
  } catch (e) {
    return fail(e)
  }
}
