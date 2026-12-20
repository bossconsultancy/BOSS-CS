import { NextRequest, NextResponse } from 'next/server'
import { scheduleKeyOk, signState, siteOrigin } from '@/lib/schedule/auth'
import { youtubeAuthUrl } from '@/lib/schedule/youtube'
import { tiktokAuthUrl } from '@/lib/schedule/tiktok'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ platform: string }> }

/** Starts "Connect YouTube" / "Connect TikTok": sends you to Google or TikTok to sign in. */
export async function GET(req: NextRequest, ctx: Ctx) {
  const { platform } = await ctx.params
  if (!scheduleKeyOk(req.nextUrl.searchParams.get('key'))) return new NextResponse('Wrong scheduler password.', { status: 401 })
  const redirect = `${siteOrigin(req)}/api/schedule/callback/${platform}`
  const state = signState(platform)
  if (platform === 'youtube') {
    if (!process.env.GOOGLE_CLIENT_ID) return new NextResponse('Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel first.', { status: 503 })
    return NextResponse.redirect(youtubeAuthUrl(redirect, state))
  }
  if (platform === 'tiktok') {
    if (!process.env.TIKTOK_CLIENT_KEY) return new NextResponse('Add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in Vercel first.', { status: 503 })
    return NextResponse.redirect(tiktokAuthUrl(redirect, state))
  }
  return new NextResponse('Unknown platform', { status: 404 })
}
