'use client'

import type { CategoryId } from '@/lib/social/brand'
import { getKey } from './client'

export type CaptionLang = 'en' | 'ta' | 'both'

// Everything is shrunk in the browser first: the site accepts at most 4.5 MB per request,
// and small pictures cost less to read.
const SIDE = 1024
const SECONDS = 90
const RATE = 16000

function shrink(src: CanvasImageSource, w: number, h: number): Promise<Blob> {
  const s = Math.min(1, SIDE / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * s)
  c.height = Math.round(h * s)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(src, 0, 0, c.width, c.height)
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error('Couldn’t read that picture.'))), 'image/jpeg', 0.78))
}

async function frames(file: File): Promise<Blob[]> {
  const v = document.createElement('video')
  v.muted = true
  v.playsInline = true
  v.preload = 'auto'
  v.src = URL.createObjectURL(file)
  try {
    await new Promise<void>((ok, bad) => {
      v.onloadeddata = () => ok()
      v.onerror = () => bad(new Error('This browser can’t read that video. Type the caption, or try Chrome.'))
    })
    const out: Blob[] = []
    for (const at of [0.08, 0.35, 0.62, 0.9]) {
      await new Promise<void>((ok) => {
        v.onseeked = () => ok()
        v.currentTime = (v.duration || 1) * at
      })
      out.push(await shrink(v, v.videoWidth, v.videoHeight))
    }
    return out
  } finally {
    URL.revokeObjectURL(v.src)
  }
}

/** The first 90 seconds of sound as a small mono WAV, or null if there is none. */
async function sound(file: File): Promise<Blob | null> {
  if (file.size > 150 * 1024 * 1024) return null // too big to open in memory
  let ctx: AudioContext | null = null
  try {
    ctx = new AudioContext()
    const full = await ctx.decodeAudioData(await file.arrayBuffer())
    const len = Math.floor(Math.min(full.duration, SECONDS) * RATE)
    if (len < RATE) return null
    const off = new OfflineAudioContext(1, len, RATE)
    const src = off.createBufferSource()
    src.buffer = full
    src.connect(off.destination)
    src.start()
    const data = (await off.startRendering()).getChannelData(0)
    let peak = 0
    for (let i = 0; i < data.length; i += 20) peak = Math.max(peak, Math.abs(data[i]))
    if (peak < 0.01) return null // silent
    const buf = new DataView(new ArrayBuffer(44 + len * 2))
    const text = (at: number, s: string) => [...s].forEach((c, i) => buf.setUint8(at + i, c.charCodeAt(0)))
    text(0, 'RIFF')
    buf.setUint32(4, 36 + len * 2, true)
    text(8, 'WAVEfmt ')
    buf.setUint32(16, 16, true)
    buf.setUint16(20, 1, true)
    buf.setUint16(22, 1, true)
    buf.setUint32(24, RATE, true)
    buf.setUint32(28, RATE * 2, true)
    buf.setUint16(32, 2, true)
    buf.setUint16(34, 16, true)
    text(36, 'data')
    buf.setUint32(40, len * 2, true)
    for (let i = 0; i < len; i++) buf.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i])) * 32767, true)
    return new Blob([buf.buffer as ArrayBuffer], { type: 'audio/wav' })
  } catch {
    return null
  } finally {
    ctx?.close()
  }
}

export async function writeCaption(files: File[], lang: CaptionLang, hint: string): Promise<{ title: string; caption: string; alts: string[]; department?: CategoryId }> {
  const video = files[0]?.type.startsWith('video/')
  const form = new FormData()
  form.set('lang', lang)
  form.set('hint', hint)
  if (video) {
    form.set('video', '1')
    const [pics, wav] = await Promise.all([frames(files[0]), sound(files[0])])
    pics.forEach((p, i) => form.append('image', p, `${i}.jpg`))
    if (wav) form.set('audio', wav, 'reel.wav')
  } else {
    for (const f of files.slice(0, 5)) {
      const bmp = await createImageBitmap(f)
      form.append('image', await shrink(bmp, bmp.width, bmp.height), 'p.jpg')
    }
  }
  const res = await fetch('/api/schedule/caption', { method: 'POST', headers: { 'x-schedule-key': getKey() }, body: form })
  const j = (await res.json().catch(() => ({}))) as { title?: string; caption?: string; alts?: string[]; department?: CategoryId; error?: string }
  if (!res.ok || !j.caption) throw new Error(j.error || 'Couldn’t write the caption. Try again.')
  return { title: j.title || '', caption: j.caption, alts: j.alts || [], department: j.department }
}
