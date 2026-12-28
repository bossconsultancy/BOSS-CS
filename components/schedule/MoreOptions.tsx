'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { PostOptions, Target } from '@/lib/schedule/types'
import { BOSS_ACCOUNTS } from '@/lib/schedule/accounts'

const split = (s: string) => s.split(/[\s,]+/).map((n) => n.replace(/^@/, '').toLowerCase()).filter(Boolean)

function Switch({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold">{label}</span>
        {hint && <span className="block text-[12.5px] leading-snug text-muted">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={on} onChange={(e) => set(e.target.checked)} />
      <span aria-hidden className="relative h-6 w-11 shrink-0 rounded-full bg-rule transition after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:bg-ink peer-checked:after:translate-x-5 peer-focus-visible:ring-4 peer-focus-visible:ring-ink/20" />
    </label>
  )
}

/** Extras Instagram accepts for this kind of post. Closed by default so the form stays short. */
export default function MoreOptions({ kind, account, file, seconds, value, onChange }: { kind: Target['as']; /** @name it's posted on: it can't invite itself. */ account?: string; file?: File; seconds: number; value: PostOptions; onChange: (o: PostOptions) => void }) {
  const [open, setOpen] = useState(false)
  const [other, setOther] = useState('')
  const [tags, setTags] = useState('')
  const BOSS = BOSS_ACCOUNTS.filter((n) => n !== account)
  const story = kind === 'story'
  const reel = kind === 'reel'
  const set = (p: Partial<PostOptions>) => onChange({ ...value, ...p })
  const picked = value.collaborators || []
  const mine = picked.filter((n) => BOSS.includes(n))
  const collab = (boss: string[], typed: string) => set({ collaborators: [...new Set([...boss, ...split(typed)])] })
  const used = [!story && !value.trial && picked.length, value.tags?.length, !story && value.firstComment?.trim(), reel && value.cover, !story && value.location, value.aiLabel, reel && value.trial, !story && value.commentsOff].filter(Boolean).length

  return (
    <div className="mt-4 rounded-xl border border-rule">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 px-3.5 py-3 text-left text-[15px] font-semibold">
        More options
        {used > 0 && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] text-white">{used}</span>}
        <ChevronDown size={18} className={`ml-auto transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="grid gap-4 border-t border-rule px-3.5 py-4">
          {reel && file && seconds > 0 && <Cover file={file} seconds={seconds} value={value.cover || 0} onChange={(cover) => set({ cover })} />}

          {!story && !value.trial && (
            <div>
              <span className="label">Collaborators</span>
              <div className="flex flex-wrap gap-1.5">
                {BOSS.map((n) => {
                  const on = mine.includes(n)
                  return (
                    <button key={n} type="button" aria-pressed={on} disabled={!on && picked.length >= 3} onClick={() => collab(on ? mine.filter((x) => x !== n) : [...mine, n], other)} className={`chip disabled:opacity-40 ${on ? 'chip-on' : ''}`}>
                      @{n}
                    </button>
                  )
                })}
              </div>
              <input className="input mt-2" value={other} onChange={(e) => (setOther(e.target.value), collab(mine, e.target.value))} placeholder="Another @account" autoCapitalize="none" autoCorrect="off" />
              <p className={`mt-1 text-[12.5px] ${picked.length > 3 ? 'text-red-700' : 'text-muted'}`}>Up to 3. The post shows on their profile too, once they accept.</p>
            </div>
          )}

          <div>
            <span className="label">Tag people</span>
            <input className="input" value={tags} onChange={(e) => (setTags(e.target.value), set({ tags: split(e.target.value) }))} placeholder="@name, @name" autoCapitalize="none" autoCorrect="off" />
          </div>

          {!story && (
            <div>
              <span className="label">First comment</span>
              <textarea className="input min-h-[64px]" value={value.firstComment || ''} onChange={(e) => set({ firstComment: e.target.value })} maxLength={2200} placeholder="e.g. a question for your followers" />
            </div>
          )}

          <div className="divide-y divide-rule">
            {!story && <Switch on={!!value.location} set={(location) => set({ location })} label="Add the BOSS office location" />}
            <Switch on={!!value.aiLabel} set={(aiLabel) => set({ aiLabel })} label="AI label" hint="For realistic pictures or video made with AI" />
            {reel && <Switch on={!!value.trial} set={(trial) => set({ trial })} label="Trial reel" hint="Shown to non-followers first, then to everyone if it does well" />}
            {!story && <Switch on={!!value.commentsOff} set={(commentsOff) => set({ commentsOff })} label="Turn off comments" hint="Instagram only" />}
          </div>
        </div>
      )}
    </div>
  )
}

function Cover({ file, seconds, value, onChange }: { file: File; seconds: number; value: number; onChange: (ms: number) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [url, setUrl] = useState('')
  useEffect(() => {
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  useEffect(() => {
    if (video.current) video.current.currentTime = value / 1000
  }, [value, url])
  return (
    <div>
      <span className="label">Reel cover</span>
      <div className="flex items-center gap-4">
        {url && <video ref={video} src={url} muted playsInline preload="auto" className="h-32 w-[72px] shrink-0 rounded-lg bg-paper object-cover ring-1 ring-rule" />}
        <input type="range" aria-label="Pick the cover frame" className="w-full accent-[#26394a]" min={0} max={Math.floor(seconds * 1000) - 100} step={100} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      </div>
    </div>
  )
}
