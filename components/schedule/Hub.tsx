'use client'

import { useState } from 'react'
import { setKey } from './client'

const TABS = [
  ['/schedule', 'Calendar'],
  ['/inbox', 'Inbox'],
  ['/results', 'Results'],
] as const

/** The frame around the Calendar, Inbox and Results pages. */
export function Hub({ on, children, actions }: { on: '/schedule' | '/inbox' | '/results'; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="sticky top-0 z-30 border-b border-rule bg-white">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
          <a href="/" className="flex items-center" title="Back to home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/boss-horizontal-navy.svg" alt="BOSS" className="h-7 w-auto" />
          </a>
          <nav className="flex gap-1 text-[14px] font-medium">
            {TABS.map(([href, name]) => (
              <a key={href} href={href} aria-current={on === href ? 'page' : undefined} className={`rounded-full px-3 py-1.5 sm:px-3.5 ${on === href ? 'bg-ink text-white' : 'text-ink2 hover:bg-paper'}`}>
                {name}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 text-[13.5px]">
            {actions}
            <a href="/social" className="hidden rounded-lg border border-rule bg-white px-3 py-1.5 font-medium hover:bg-paper lg:block">Social posts</a>
            <a href="/" className="hidden whitespace-nowrap rounded-lg border border-rule bg-white px-3 py-1.5 font-medium hover:bg-paper sm:block">⌂ Home</a>
          </div>
        </div>
      </header>
      {children}
    </div>
  )
}

export function KeyGate({ error }: { error?: string | null }) {
  const [value, setValue] = useState('')
  return (
    <div className="mx-auto mt-16 max-w-md rounded-[24px] border border-rule bg-white p-7">
      <h1 className="font-display text-[24px] font-semibold">Scheduler password</h1>
      <p className="mt-1 text-[15px] text-muted">The BOSS accounts have their own password (SCHEDULE_PASSWORD in Vercel). This computer remembers it.</p>
      <form
        className="mt-5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          setKey(value.trim())
          window.location.reload()
        }}
      >
        <input type="password" autoFocus className="input" aria-label="Scheduler password" value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="btn-ink" disabled={!value.trim()}>Open</button>
      </form>
      {error && error !== 'Wrong scheduler password.' && <p className="mt-3 text-[14px] text-live">{error}</p>}
    </div>
  )
}
