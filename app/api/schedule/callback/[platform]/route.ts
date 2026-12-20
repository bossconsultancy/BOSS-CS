import { NextRequest, NextResponse } from 'next/server'
import { checkState, siteOrigin } from '@/lib/schedule/auth'
import { youtubeFinishConnect } from '@/lib/schedule/youtube'
import { tiktokFinishConnect } from '@/lib/schedule/tiktok'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ platform: string }> }

/** Google / TikTok send you back here after you sign in. */
export async function GET(req: NextRequest, ctx: Ctx) {
  const { platform } = await ctx.params
  const origin = siteOrigin(req)
  const back = (q: string) => NextResponse.redirect(`${origin}/schedule?${q}`)
  const p = req.nextUrl.searchParams
  if (p.get('error')) return back(`connectError=${encodeURIComponent(p.get('error_description') || p.get('error') || 'Sign-in was cancelled')}`)
  if (!checkState(platform, p.get('state'))) return back('connectError=' + encodeURIComponent('The sign-in link expired. Try again.'))
  const code = p.get('code')
  if (!code) return back('connectError=' + encodeURIComponent('No sign-in code came back.'))
  const redirect = `${origin}/api/schedule/callback/${platform}`
  try {
    if (platform === 'youtube') await youtubeFinishConnect(code, redirect)
    else if (platform === 'tiktok') await tiktokFinishConnect(code, redirect)
    else return back('connectError=Unknown')
    return back(`connected=${platform}`)
  } catch (e) {
    return back('connectError=' + encodeURIComponent(e instanceof Error ? e.message : 'Sign-in failed'))
  }
}
