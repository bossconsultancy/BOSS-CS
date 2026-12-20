import { NextRequest, NextResponse } from 'next/server'
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client'
import { scheduleKeyOk } from '@/lib/schedule/auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The browser uploads photos and videos straight to private storage (big videos never pass through
// the site's own functions). This route only hands out a short-lived permission to do that.
export async function POST(req: NextRequest) {
  const body = (await req.json()) as HandleUploadBody
  try {
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        if (!scheduleKeyOk(clientPayload)) throw new Error('Wrong scheduler password.')
        if (!/^schedule\/media\/[a-z0-9]+\/[\w.-]+$/i.test(pathname)) throw new Error('Bad file name.')
        return {
          allowedContentTypes: ['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'],
          maximumSizeInBytes: 300 * 1024 * 1024,
          addRandomSuffix: false,
          allowOverwrite: true,
        }
      },
    })
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Upload failed' }, { status: 400 })
  }
}
