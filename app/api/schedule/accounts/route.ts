import { NextRequest, NextResponse } from 'next/server'
import { requireKey } from '@/lib/schedule/auth'
import { instagramAccounts } from '@/lib/schedule/instagram'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** The Instagram accounts a post can go to. Doesn't touch storage. */
export async function GET(req: NextRequest) {
  const denied = requireKey(req)
  if (denied) return denied
  return NextResponse.json({ accounts: await instagramAccounts().catch(() => []) })
}
