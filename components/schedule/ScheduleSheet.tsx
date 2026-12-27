'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Platform, ScheduleItem, Target } from '@/lib/schedule/types'
import { action, ApiError, getKey, makeThumb, newId, setKey, uploadMedia, videoSeconds } from './client'

export interface SheetStart {
  title?: string
  caption?: string
  /** Files already made on the site (finished post images). */
  files?: File[]
  /** Hint: this design is a 9:16 story. */
  story?: boolean
  /** Post time to start with (a day picked on the calendar). */
  when?: number
}

function pad(n: number) {
  return String(n).padStart(2, '0')
}
/** Value for <input type="datetime-local"> in the computer's own time zone. */
function localValue(ms: number) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
function defaultTime() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(19, 0, 0, 0)
  return d.getTime()
}

export default function ScheduleSheet({ start, onClose, onDone }: { start?: SheetStart; onClose: () => void; onDone?: (item: ScheduleItem) => void }) {
  const [files, setFiles] = useState<File[]>(start?.files || [])
  const [title, setTitle] = useState(start?.title || '')
  const [caption, setCaption] = useState(start?.caption || '')
  const [when, setWhen] = useState(localValue(start?.when || defaultTime()))
  const [ig, setIg] = useState(true)
  const [fb, setFb] = useState(true)
  const [seconds, setSeconds] = useState(0)
  const [igAs, setIgAs] = useState<NonNullable<Target['as']>>(start?.story ? 'story' : 'post')
  const [yt, setYt] = useState(false)
  const [tt, setTt] = useState(false)
  const [phone, setPhone] = useState(false)
  const [key, setKeyState] = useState(getKey())
  const [needKey, setNeedKey] = useState(!getKey())
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)

  const hasVideo = files.some((f) => f.type.startsWith('video/'))
  const previews = useMemo(() => files.map((f) => ({ url: URL.createObjectURL(f), video: f.type.startsWith('video/') })), [files])
  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews])

  useEffect(() => {
    if (!hasVideo) {
      setYt(false)
      setTt(false)
    } else if (files.length === 1) setIgAs((a) => (a === 'story' ? a : 'reel'))
  }, [hasVideo, files.length])

  useEffect(() => {
    let live = true
    setSeconds(0)
    if (files.length === 1 && hasVideo) videoSeconds(files[0]).then((s) => live && setSeconds(s))
    return () => {
      live = false
    }
  }, [files, hasVideo])

  const fbLimit = igAs === 'story' ? 60 : 90
  const fbTooLong = hasVideo && seconds > fbLimit + 0.5
  const shareFb = ig && fb && !fbTooLong

  function addFiles(list: FileList | null) {
    if (!list) return
    const picked = Array.from(list).filter((f) => /^(image\/(jpeg|png)|video\/(mp4|quicktime))$/.test(f.type))
    if (!picked.length) return setError('Use JPG or PNG photos, or an MP4 / MOV video.')
    setError(null)
    setFiles((cur) => (picked.some((f) => f.type.startsWith('video/')) ? picked.slice(0, 1) : [...cur.filter((f) => !f.type.startsWith('video/')), ...picked].slice(0, 10)))
  }

  async function submit(draft = false) {
    setError(null)
    if (needKey) {
      if (!key.trim()) return setError('Type the scheduler password.')
      setKey(key.trim())
    }
    if (!files.length) return setError('Add a photo or a video.')
    const ms = new Date(when).getTime()
    if (!Number.isFinite(ms) || ms < Date.now() - 60_000) return setError('Pick a time in the future.')
    if (!ig && !yt && !tt && !phone) return setError('Choose at least one place to post.')
    if (ig && igAs === 'story' && files.length > 1) return setError('A story takes one photo or video.')
    const id = newId()
    try {
      setBusy('Uploading 0%')
      const media = await uploadMedia(id, files, (p) => setBusy(`Uploading ${p}%`))
      setBusy('Saving to the calendar')
      const thumb = await makeThumb(files[0])
      const targets: Partial<Record<Platform, object>> = {}
      if (ig) targets.instagram = { as: igAs }
      if (shareFb) targets.facebook = { as: igAs }
      if (yt) targets.youtube = { title: title || caption.split('\n')[0].slice(0, 90), privacy: 'public' }
      if (tt) targets.tiktok = {}
      if (phone) targets.phone = {}
      const { item } = await action({ action: 'create', title: title || caption.split('\n')[0].slice(0, 80) || 'Untitled post', when: ms, caption, media, thumb, draft, targets })
      onDone?.(item)
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.needKey) {
        setKey('')
        setNeedKey(true)
      }
      setError(e instanceof Error ? e.message : 'Could not schedule it.')
    } finally {
      setBusy(null)
    }
  }

  const Check = ({ on, set, label, hint, disabled }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) => (
    <label className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition ${disabled ? 'cursor-not-allowed opacity-40' : on ? 'border-ink bg-paper' : 'border-rule hover:border-ink/50'}`}>
      <input type="checkbox" className="mt-1 h-4 w-4 accent-[#26394a]" checked={on && !disabled} disabled={disabled} onChange={(e) => set(e.target.checked)} />
      <span>
        <span className="block text-[15px] font-semibold text-ink">{label}</span>
        {hint && <span className="block text-[13px] leading-snug text-muted">{hint}</span>}
      </span>
    </label>
  )

  // Drawn on the page body so it covers the screen even when opened from inside an animated card.
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-6" onClick={() => !busy && onClose()}>
      <div className="max-h-[94vh] w-full max-w-[640px] overflow-y-auto rounded-t-[24px] bg-white p-5 text-ink shadow-2xl sm:rounded-[24px] sm:p-7" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="meta text-muted">Scheduler</div>
            <h2 className="mt-0.5 font-display text-[24px] font-semibold leading-tight">Schedule this post</h2>
          </div>
          <button onClick={onClose} disabled={Boolean(busy)} className="flex h-9 w-9 items-center justify-center rounded-full bg-paper text-lg hover:bg-paper2" aria-label="Close">
            ✕
          </button>
        </div>

        {/* Media */}
        <div className="mt-5">
          <span className="label">Photos or video</span>
          <div className="flex flex-wrap gap-2">
            {previews.map((p, i) => (
              <div key={p.url} className="relative h-28 w-[90px] overflow-hidden rounded-lg bg-paper ring-1 ring-rule">
                {p.video ? <video src={p.url} muted playsInline className="h-full w-full object-cover" /> : /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.url} alt="" className="h-full w-full object-cover" />}
                <button onClick={() => setFiles((f) => f.filter((_, n) => n !== i))} className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-xs text-white" aria-label="Remove">
                  ✕
                </button>
                {p.video && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] font-semibold text-white">VIDEO</span>}
              </div>
            ))}
            <button onClick={() => picker.current?.click()} className="flex h-28 w-[90px] flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-rule text-[12px] font-semibold text-muted hover:border-ink hover:text-ink">
              <span className="text-2xl leading-none">+</span>
              {files.length ? 'Add' : 'Photo / video'}
            </button>
            <input ref={picker} type="file" accept="image/jpeg,image/png,video/mp4,video/quicktime" multiple className="hidden" onChange={(e) => addFiles(e.target.files)} />
          </div>
          <p className="mt-2 text-[12.5px] text-muted">Up to 10 photos, or one vertical video.</p>
        </div>

        {/* Words */}
        <div className="mt-5 grid gap-4">
          <div>
            <span className="label">Title</span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Free resume review for newcomers" maxLength={100} />
          </div>
          <div>
            <span className="label">Caption</span>
            <textarea className="input min-h-[120px] leading-relaxed" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Caption and hashtags" maxLength={2200} />
            <div className="mt-1 text-right text-[12px] text-muted">{caption.length} / 2200</div>
          </div>
          <div>
            <span className="label">When</span>
            <input type="datetime-local" className="input" value={when} onChange={(e) => setWhen(e.target.value)} />
            <p className="mt-1 text-[12.5px] text-muted">Goes out within about 30 minutes of this time.</p>
          </div>
        </div>

        {/* Where */}
        <div className="mt-5">
          <span className="label">Where</span>
          <div className="grid gap-2">
            <Check on={ig} set={setIg} label="Instagram" />
            {ig && (
              <div className="ml-10 flex flex-wrap items-center gap-2">
                {(hasVideo && files.length === 1 ? (['reel', 'story'] as const) : files.length > 1 ? (['post'] as const) : (['post', 'story'] as const)).map((a) => (
                  <button key={a} onClick={() => setIgAs(a)} className={`chip ${igAs === a ? 'chip-on' : ''}`}>
                    {a === 'post' ? (files.length > 1 ? 'Carousel post' : 'Feed post') : a === 'reel' ? 'Reel' : 'Story'}
                  </button>
                ))}
                <label className={`ml-auto flex items-center gap-2.5 text-[14px] font-semibold ${fbTooLong ? 'opacity-50' : 'cursor-pointer'}`}>
                  Share to Facebook
                  <input type="checkbox" role="switch" className="peer sr-only" checked={shareFb} disabled={fbTooLong} onChange={(e) => setFb(e.target.checked)} />
                  <span aria-hidden className="relative h-6 w-11 rounded-full bg-rule transition after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:bg-[#1877f2] peer-checked:after:translate-x-5 peer-focus-visible:ring-4 peer-focus-visible:ring-ink/20" />
                </label>
                {fbTooLong && <p className="w-full text-[12.5px] text-red-700">Facebook takes {igAs === 'story' ? 'story videos' : 'reels'} up to {fbLimit} seconds. This one is {Math.round(seconds)}.</p>}
              </div>
            )}
            {hasVideo && <Check on={yt} set={setYt} label="YouTube Shorts" />}
            {hasVideo && <Check on={tt} set={setTt} label="TikTok" hint="Lands in your TikTok inbox to finish there" />}
            <Check on={phone} set={setPhone} label="Post from my phone" hint="Reminds you here, with Save and Copy caption buttons" />
          </div>
        </div>

        {needKey && (
          <div className="mt-5">
            <span className="label">Scheduler password</span>
            <input type="password" className="input" value={key} onChange={(e) => setKeyState(e.target.value)} placeholder="The SCHEDULE_PASSWORD from Vercel" />
          </div>
        )}

        {error && <div className="mt-4 rounded-xl bg-live/10 px-4 py-3 text-[14px] text-live">{error}</div>}

        <div className="mt-6 flex items-center justify-end gap-2">
          <button onClick={() => submit(true)} disabled={Boolean(busy)} className="btn-line">Save as draft</button>
          <button onClick={() => submit()} disabled={Boolean(busy)} className="btn-ink min-w-[160px]">
            {busy || 'Schedule'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
