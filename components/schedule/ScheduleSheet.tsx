'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles } from 'lucide-react'
import type { InstagramAccount, MediaFile, Platform, PostOptions, ScheduleItem, Target } from '@/lib/schedule/types'
import { ACCOUNT_COLOUR, DEPARTMENT_ACCOUNT, MAIN_ACCOUNT } from '@/lib/schedule/accounts'
import { CATEGORIES, type CategoryId } from '@/lib/social/brand'
import { countTags, TAG_LIMIT } from '@/lib/social/hashtags'
import { action, ApiError, getKey, loadAccounts, loadFiles, loadPosted, makeThumb, standIns, newId, setKey, uploadMedia, videoSeconds } from './client'
import MoreOptions from './MoreOptions'
import { writeCaption, type CaptionLang } from './write'

const LANG = 'boss.schedule.captionLang'
const SHARE = 'boss.schedule.shareFacebook'
const LANGS: [CaptionLang, string][] = [
  ['en', 'English'],
  ['ta', 'தமிழ்'],
  ['both', 'Both'],
]

export interface SheetStart {
  title?: string
  caption?: string
  /** Files already made on the site (finished post images). */
  files?: File[]
  /** Hint: this design is a 9:16 story. */
  story?: boolean
  /** Post time to start with (a day picked on the calendar). */
  when?: number
  /** What the post is about, to suggest an account. */
  department?: CategoryId
  /** Duplicating this post: same files and words, for another place or time. */
  from?: ScheduleItem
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

export default function ScheduleSheet({ start, accounts: given, connected, onClose, onDone }: { start?: SheetStart; /** Instagram accounts, if the page already knows them. */ accounts?: InstagramAccount[]; /** Video places that are signed in; the others aren't offered. */ connected?: { youtube?: boolean; tiktok?: boolean; /** TikTok only accepts drafts here. */ inbox?: boolean }; onClose: () => void; onDone?: (item: ScheduleItem) => void }) {
  const [files, setFiles] = useState<File[]>(start?.files || [])
  const from = start?.from
  const [title, setTitle] = useState(from?.title || start?.title || '')
  const [caption, setCaption] = useState(from?.caption || start?.caption || '')
  const [when, setWhen] = useState(localValue(from && from.when > Date.now() ? from.when : start?.when || defaultTime()))
  // A duplicate starts on the places the original isn't on. Nothing left? Then it's a repost to Instagram.
  const other = (p: 'youtube' | 'tiktok') => Boolean(from?.hasVideo && !from.accountName && connected?.[p] && !from.targets[p])
  const [ig, setIg] = useState(!from || !from.targets.instagram || (!other('youtube') && !other('tiktok')))
  const already = (p: Platform) => {
    const t = from?.targets[p]
    return !t ? undefined : t.state === 'done' || t.state === 'sent' ? 'Already posted here' : t.state === 'failed' ? 'Didn’t go out last time' : 'Already scheduled here'
  }
  const kept = useRef(new Map<File, MediaFile>())
  const [fetching, setFetching] = useState(Boolean(from?.media.length || from?.targets.instagram?.remoteId))
  // Off unless this computer last chose it: the team shares to Facebook from the Instagram app, which links the two posts.
  const [fb, setFb] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [igAs, setIgAs] = useState<NonNullable<Target['as']>>(from?.targets.instagram?.as || (start?.story ? 'story' : 'post'))
  const [yt, setYt] = useState(false)
  const [tt, setTt] = useState(false)
  const [phone, setPhone] = useState(false)
  const [key, setKeyState] = useState(getKey())
  const [needKey, setNeedKey] = useState(!getKey())
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const pct = busy?.startsWith('Uploading') ? Number(busy.match(/\d+/)?.[0] || 0) : 100
  const [lang, setLang] = useState<CaptionLang>('en')
  const [writing, setWriting] = useState(false)
  const [options, setOptions] = useState<PostOptions>(from?.options ? { ...from.options, trial: undefined } : {})
  const [now, setNow] = useState(false)
  const [accounts, setAccounts] = useState<InstagramAccount[]>(given || [])
  const [accountId, setAccountId] = useState(from?.account || '')
  const [about, setAbout] = useState<CategoryId | undefined>(start?.department)
  const account = accounts.find((a) => a.id === accountId) || accounts[0]
  const suited = accounts.find((a) => about && a.username === DEPARTMENT_ACCOUNT[about])
  useEffect(() => {
    if (!given && getKey()) loadAccounts().then(setAccounts, () => {})
  }, [given])

  /** Department posts stay on that department: TikTok and YouTube belong to BOSS as a whole. */
  function pickAccount(a: InstagramAccount) {
    setAccountId(a.id)
    setOptions((o) => ({ ...o, collaborators: o.collaborators?.filter((n) => n !== a.username) }))
    if (video) {
      setYt(a.main && Boolean(connected?.youtube))
      setTt(a.main && Boolean(connected?.tiktok))
    }
  }
  const alts = useRef(new Map<File, string>())
  // A duplicate can be scheduled straight away: its files are in storage. They open here only for the preview and the AI.
  useEffect(() => {
    const posted = from?.targets.instagram?.remoteId
    if (!from || (!from.media.length && !posted)) return
    let live = true
    const keep = (list: File[]) =>
      list.forEach((f, i) => {
        kept.current.set(f, from.media[i])
        if (from.media[i].alt) alts.current.set(f, from.media[i].alt!)
      })
    if (from.media.length) {
      const blanks = standIns(from.media)
      keep(blanks)
      setFiles(blanks)
      setFetching(false)
      loadFiles(from.media)
        .then((list) => {
          if (!live) return
          keep(list)
          setFiles((now) => now.map((f) => list[blanks.indexOf(f)] || f))
        })
        .catch(() => {}) // no preview, but it can still be scheduled
    } else {
      loadPosted(posted!, from.account)
        .then((list) => live && setFiles(list))
        .catch((e) => live && setError(`${e instanceof Error && !(e instanceof TypeError) ? e.message : 'Instagram didn’t send the file.'} Add ${from.hasVideo ? 'the video' : 'the photos'} here to go on.`))
        .finally(() => live && setFetching(false))
    }
    return () => {
      live = false
    }
  }, [from])
  const [undo, setUndo] = useState<{ title: string; caption: string } | null>(null)
  const run = useRef(0)
  const typed = useRef({ title, caption })
  typed.current = { title, caption }
  const byAi = useRef({ title: '', caption: '' })

  useEffect(() => {
    try {
      const l = localStorage.getItem(LANG) as CaptionLang | null
      if (l && LANGS.some(([v]) => v === l)) setLang(l)
      setFb(localStorage.getItem(SHARE) === '1')
    } catch {
      // private mode
    }
  }, [])

  /** auto = started by adding a file: it only fills an empty caption, never replaces typed words. */
  async function write(list: File[], l: CaptionLang, auto = false) {
    if (!list.length) return setError('Add a photo or a video first.')
    if (!getKey()) {
      if (!auto) setError('Type the scheduler password below first.')
      return
    }
    const mine = ++run.current
    const before = typed.current
    // Words the team typed steer the caption; words the AI wrote earlier don't.
    const hint = [before.title !== byAi.current.title && before.title, before.caption !== byAi.current.caption && before.caption].filter(Boolean).join('\n')
    setError(null)
    setUndo(null)
    setWriting(true)
    try {
      const r = await writeCaption(list, l, hint)
      if (mine !== run.current) return
      if (!list[0].type.startsWith('video/')) list.forEach((f, i) => r.alts[i] && alts.current.set(f, r.alts[i]))
      setAbout(r.department)
      const now = typed.current
      if (now.caption !== before.caption) return // typed meanwhile: keep theirs
      const aiTitle = byAi.current.title
      byAi.current = r
      setUndo(before.caption ? before : null)
      setCaption(r.caption)
      if (!now.title || now.title === aiTitle) setTitle(r.title) // a title the team typed stays
    } catch (e) {
      if (mine === run.current) setError(e instanceof Error ? e.message : 'Couldn’t write the caption.')
    } finally {
      if (mine === run.current) setWriting(false)
    }
  }

  function shareChoice(on: boolean) {
    setFb(on)
    try {
      localStorage.setItem(SHARE, on ? '1' : '0')
    } catch {
      // private mode
    }
  }

  function pickLang(l: CaptionLang) {
    setLang(l)
    try {
      localStorage.setItem(LANG, l)
    } catch {
      // private mode
    }
    // Still the AI's own words (or still being written): write it again in the new language.
    if (l !== lang && files.length && (writing || (caption && caption === byAi.current.caption))) write(files, l)
  }

  const hasVideo = files.some((f) => f.type.startsWith('video/'))
  // Known from the original before its file is here, so the places to post show at once.
  const video = hasVideo || Boolean(from?.hasVideo && !files.length)
  const single = files.length <= 1
  const opening = files.some((f) => !f.size)
  const previews = useMemo(() => files.map((f) => ({ url: URL.createObjectURL(f), video: f.type.startsWith('video/'), blank: !f.size })), [files])
  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews])

  useEffect(() => {
    if (!video) {
      setYt(false)
      setTt(false)
    } else if (single) {
      setIgAs((a) => (a === 'story' ? a : 'reel'))
      setYt(from ? other('youtube') : Boolean(connected?.youtube) && account?.main !== false)
      setTt(from ? other('tiktok') : Boolean(connected?.tiktok) && account?.main !== false)
    }
    // Only when a video is added or removed, so a box someone unticked stays unticked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video, single])

  useEffect(() => {
    let live = true
    setSeconds(0)
    if (files.length === 1 && hasVideo && files[0].size) videoSeconds(files[0]).then((s) => live && setSeconds(s))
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
    const clip = picked.find((f) => f.type.startsWith('video/'))
    const next = clip ? [clip] : [...files.filter((f) => !f.type.startsWith('video/')), ...picked].slice(0, 10)
    setFiles(next)
    if (!typed.current.caption.trim()) write(next, lang, true)
  }

  async function submit(draft = false) {
    setError(null)
    if (needKey) {
      if (!key.trim()) return setError('Type the scheduler password.')
      setKey(key.trim())
    }
    if (!files.length) return setError('Add a photo or a video.')
    const ms = now && !draft ? Date.now() : new Date(when).getTime()
    if (!Number.isFinite(ms) || ms < Date.now() - 60_000) return setError('Pick a time in the future.')
    if (!ig && !yt && !tt && !phone) return setError('Choose at least one place to post.')
    if (ig && igAs === 'story' && files.length > 1) return setError('A story takes one photo or video.')
    const id = newId()
    try {
      setBusy('Uploading 0%')
      // Files of the original are used again as they are; only new ones are uploaded.
      const added = files.filter((f) => !kept.current.has(f))
      const sent = added.length ? await uploadMedia(id, added, (p) => setBusy(`Uploading ${p}%`)) : []
      const media = files.map((f): MediaFile => ({ ...(kept.current.get(f) || sent[added.indexOf(f)]) }))
      setBusy('Saving to the calendar')
      media.forEach((m, i) => (m.alt = alts.current.get(files[i])))
      const thumb = !files[0].size ? from?.thumb : await makeThumb(files[0], options.cover ? options.cover / 1000 : undefined)
      const targets: Partial<Record<Platform, object>> = {}
      if (ig) targets.instagram = { as: igAs }
      if (shareFb) targets.facebook = { as: igAs }
      if (yt) targets.youtube = { title: title || caption.split('\n')[0].slice(0, 90), privacy: 'public' }
      if (tt) targets.tiktok = {}
      if (phone) targets.phone = {}
      const { item } = await action({ action: 'create', title: title || caption.split('\n')[0].slice(0, 80) || 'Untitled post', when: ms, caption, media, thumb, draft, account: ig ? account?.id : undefined, options, targets, reuse: files.flatMap((f) => kept.current.get(f)?.path || []) })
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
            <h2 className="mt-0.5 font-display text-[24px] font-semibold leading-tight">{from ? 'Duplicate this post' : 'Schedule this post'}</h2>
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
              <div
                key={p.url}
                draggable={previews.length > 1}
                onDragStart={(e) => e.dataTransfer.setData('text/slide', String(i))}
                onDragOver={(e) => e.dataTransfer.types.includes('text/slide') && e.preventDefault()}
                onDrop={(e) => {
                  if (!e.dataTransfer.types.includes('text/slide')) return
                  e.preventDefault()
                  const from = Number(e.dataTransfer.getData('text/slide'))
                  setFiles((f) => {
                    const next = [...f]
                    next.splice(i, 0, ...next.splice(from, 1))
                    return next
                  })
                }}
                className={`relative h-28 w-[90px] overflow-hidden rounded-lg bg-paper ring-1 ring-rule ${previews.length > 1 ? 'cursor-grab' : ''}`}
              >
                {p.blank ? /* eslint-disable-next-line @next/next/no-img-element */ from?.thumb && <img src={from.thumb} alt="" className="h-full w-full object-cover" /> : p.video ? <video src={p.url} muted playsInline className="h-full w-full object-cover" /> : /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.url} alt="" draggable={false} className="h-full w-full object-cover" />}
                <button onClick={() => setFiles((f) => f.filter((_, n) => n !== i))} className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-xs text-white" aria-label="Remove">
                  ✕
                </button>
                {p.video && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] font-semibold text-white">VIDEO</span>}
              </div>
            ))}
            {fetching && (
              <div role="status" className="relative h-28 w-[90px] animate-pulse overflow-hidden rounded-lg bg-paper ring-1 ring-rule">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {from?.thumb && <img src={from.thumb} alt="" className="h-full w-full object-cover opacity-50" />}
                <span className="absolute inset-x-0 bottom-1 text-center text-[11px] font-semibold">Opening…</span>
              </div>
            )}
            <button disabled={fetching} onClick={() => picker.current?.click()} className="flex h-28 w-[90px] flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-rule text-[12px] font-semibold text-muted hover:border-ink hover:text-ink">
              <span className="text-2xl leading-none">+</span>
              {files.length ? 'Add' : 'Photo / video'}
            </button>
            <input ref={picker} type="file" accept="image/jpeg,image/png,video/mp4,video/quicktime" multiple className="hidden" onChange={(e) => addFiles(e.target.files)} />
          </div>
          <p className="mt-2 text-[12.5px] text-muted">{files.length > 1 ? 'Drag to change the order.' : 'Up to 10 photos, or one vertical video.'}</p>
        </div>

        {/* Words */}
        <div className="mt-5 grid gap-4">
          <div>
            <span className="label">Title</span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Free resume review for newcomers" maxLength={100} />
          </div>
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="label !mb-0 mr-auto">Caption</span>
              {LANGS.map(([v, name]) => (
                <button key={v} type="button" onClick={() => pickLang(v)} aria-pressed={lang === v} className={`rounded-full px-2.5 py-1 text-[12.5px] font-semibold ${lang === v ? 'bg-paper2 text-ink' : 'text-muted hover:text-ink'}`}>
                  {name}
                </button>
              ))}
              <button type="button" onClick={() => write(files, lang)} disabled={writing || !files.length || opening || Boolean(busy)} className="ml-1 inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1 text-[12.5px] font-semibold text-white hover:bg-black disabled:opacity-40">
                <Sparkles size={14} className={writing ? 'animate-pulse' : ''} />
                {writing ? 'Writing…' : caption ? 'Rewrite' : 'Write'}
              </button>
            </div>
            <textarea aria-busy={writing} className={`input min-h-[270px] leading-relaxed ${writing ? 'animate-pulse' : ''}`} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={writing ? (hasVideo ? 'Watching and listening…' : 'Looking at your photos…') : 'Add a photo or video and it writes itself'} maxLength={2200} />
            <div className="mt-1 flex justify-between text-[12px] text-muted">
              {undo ? (
                <button
                  type="button"
                  className="font-semibold text-ink2 underline"
                  onClick={() => {
                    setTitle(undo.title)
                    setCaption(undo.caption)
                    setUndo(null)
                  }}
                >
                  Undo rewrite
                </button>
              ) : (
                <span>{countTags(caption) > TAG_LIMIT && (ig || tt) ? 'Instagram and TikTok get the first 5 hashtags' : ''}</span>
              )}
              <span>{caption.length} / 2200</span>
            </div>
          </div>
          <div>
            <span className="label">When</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setNow((v) => !v)} aria-pressed={now} className={`chip shrink-0 ${now ? 'chip-on' : ''}`}>
                Post now
              </button>
              <input type="datetime-local" className={`input ${now ? 'opacity-40' : ''}`} value={when} onFocus={() => setNow(false)} onChange={(e) => (setNow(false), setWhen(e.target.value))} />
            </div>
            <p className="mt-1 text-[12.5px] text-muted">{now ? 'Keep the Scheduler open until it’s posted.' : 'Goes out within about 30 minutes of this time.'}</p>
          </div>
        </div>

        {/* Where */}
        <div className="mt-5">
          <span className="label">Where</span>
          <div className="grid gap-2">
            <Check on={ig} set={setIg} label="Instagram" hint={!from?.account || from.account === account?.id ? already('instagram') : undefined} />
            {ig && accounts.length > 1 && (
              <div className="ml-10" role="radiogroup" aria-label="Instagram account">
                <div className="flex flex-wrap gap-1.5">
                  {accounts.map((a) => (
                    <button key={a.id} type="button" role="radio" aria-checked={a.id === account?.id} onClick={() => pickAccount(a)} className={`chip ${a.id === account?.id ? 'chip-on' : ''}`}>
                      <span className="h-2.5 w-2.5 rounded-full ring-1 ring-white/70" style={{ background: ACCOUNT_COLOUR[a.username] || '#667085' }} />@{a.username}
                    </button>
                  ))}
                </div>
                {about && suited && suited.id !== account?.id && (
                  <button type="button" onClick={() => pickAccount(suited)} className="mt-2 text-[13px] font-semibold text-ink2 underline">
                    Looks like {CATEGORIES[about].short}. Post on @{suited.username} instead?
                  </button>
                )}
              </div>
            )}
            {ig && (
              <div className="ml-10 flex flex-wrap items-center gap-2">
                {(video && single ? (['reel', 'story'] as const) : files.length > 1 ? (['post'] as const) : (['post', 'story'] as const)).map((a) => (
                  <button key={a} onClick={() => setIgAs(a)} className={`chip ${igAs === a ? 'chip-on' : ''}`}>
                    {a === 'post' ? (files.length > 1 ? 'Carousel post' : 'Feed post') : a === 'reel' ? 'Reel' : 'Story'}
                  </button>
                ))}
                <label className={`ml-auto flex items-center gap-2.5 text-[14px] font-semibold ${fbTooLong ? 'opacity-50' : 'cursor-pointer'}`}>
                  Share to Facebook
                  <input type="checkbox" role="switch" className="peer sr-only" checked={shareFb} disabled={fbTooLong} onChange={(e) => shareChoice(e.target.checked)} />
                  <span aria-hidden className="relative h-6 w-11 rounded-full bg-rule transition after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:bg-[#1877f2] peer-checked:after:translate-x-5 peer-focus-visible:ring-4 peer-focus-visible:ring-ink/20" />
                </label>
                {fbTooLong && <p className="w-full text-[12.5px] text-red-700">Facebook takes {igAs === 'story' ? 'story videos' : 'reels'} up to {fbLimit} seconds. This one is {Math.round(seconds)}.</p>}
              </div>
            )}
            {video && connected?.youtube && <Check on={yt} set={setYt} label="YouTube Shorts" hint={already('youtube')} />}
            {video && connected?.tiktok && <Check on={tt} set={setTt} label="TikTok" hint={connected.inbox ? 'Lands in your TikTok inbox to finish there' : already('tiktok')} />}
            <Check on={phone} set={setPhone} label="Post from my phone" hint="Reminds you here, with Save and Copy caption buttons" />
          </div>
        </div>

        {ig && <MoreOptions kind={igAs} account={account?.username || MAIN_ACCOUNT} file={hasVideo && files[0].size ? files[0] : undefined} seconds={seconds} value={options} onChange={setOptions} />}

        {needKey && (
          <div className="mt-5">
            <span className="label">Scheduler password</span>
            <input type="password" className="input" value={key} onChange={(e) => setKeyState(e.target.value)} placeholder="The SCHEDULE_PASSWORD from Vercel" />
          </div>
        )}

        {error && <div className="mt-4 rounded-xl bg-live/10 px-4 py-3 text-[14px] text-live">{error}</div>}

        {busy && (
          <div className="mt-5" role="status">
            <div className="flex justify-between text-[13.5px] font-semibold">
              <span>{busy.startsWith('Uploading') ? 'Uploading. Keep this open.' : busy}</span>
              <span>{pct}%</span>
            </div>
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-rule">
              <div className="h-full rounded-full bg-ink transition-[width] duration-300" style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2">
          <button onClick={() => submit(true)} disabled={Boolean(busy) || fetching} className="btn-line">Save as draft</button>
          <button onClick={() => submit()} disabled={Boolean(busy) || fetching} className="btn-ink min-w-[160px]">
            {busy ? 'Please wait…' : now ? 'Post now' : 'Schedule'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
