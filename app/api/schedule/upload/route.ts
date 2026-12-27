import { NextRequest, NextResponse } from 'next/server'
import { issueSignedToken } from '@vercel/blob'
import { handleUploadPresigned, type HandleUploadPresignedBody } from '@vercel/blob/client'
import { scheduleKeyOk } from '@/lib/schedule/auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TYPES = ['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime']
const MAX = 300 * 1024 * 1024

// The browser uploads photos and videos straight to private storage (big videos never pass through
// the site's own functions). This route only hands out a short-lived permission for one file.
// It uses signed links rather than BLOB_READ_WRITE_TOKEN, which this project's storage doesn't have:
// the store is connected with BLOB_STORE_ID and Vercel's own sign-in (OIDC). Both kinds work here.
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as HandleUploadPresignedBody
    const result = await handleUploadPresigned({
      body,
      request: req,
      // Only checks "upload finished" callbacks, which aren't used; the library just wants it to be set.
      webhookPublicKey: process.env.BLOB_WEBHOOK_PUBLIC_KEY || 'unused',
      getSignedToken: async (pathname, clientPayload) => {
        if (!scheduleKeyOk(clientPayload)) throw new Error('Wrong scheduler password.')
        if (!/^schedule\/media\/[a-z0-9]+\/[\w.-]+$/i.test(pathname)) throw new Error('Bad file name.')
        const validUntil = Date.now() + 60 * 60_000
        const limits = { validUntil, allowedContentTypes: TYPES, maximumSizeInBytes: MAX }
        return {
          token: await issueSignedToken({ pathname, operations: ['put'], ...limits }),
          urlOptions: { ...limits, addRandomSuffix: false, allowOverwrite: true },
        }
      },
    })
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Upload failed' }, { status: 400 })
  }
}
