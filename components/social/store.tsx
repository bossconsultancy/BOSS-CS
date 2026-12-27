'use client'

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORY_LIST, CategoryId, FormatId, normaliseStyle, PostType, StyleId } from '@/lib/social/brand'
import { Idea, Source } from '@/lib/social/ideas'
import { PostContent } from '@/lib/social/post'
import { idbGet, idbSet } from '@/lib/social/idb'
import type { DesignLang, DesignSpec, DesignFields } from '@/lib/social/design/templates'
import { LIBRARY_PHOTO, stockIsReady, stockSpec, type StockResult } from '@/lib/social/stockClient'
import { PHOTO_FOCUS, pickLook, postToDesign } from '@/lib/social/design/fromPost'
import { renderDesign } from '@/lib/social/design/render'

const toDesignFormat = (f: FormatId) => (f === 'square' ? 'square' : f === 'story' ? 'story' : 'ig_post') as 'square' | 'story' | 'ig_post'

/* ---------------- Types ---------------- */

export interface Config {
  imageProvider: 'gemini' | 'openai' | 'mock' | null
  imageModel: string
  textProvider: 'openai' | 'gemini' | null
  /** Posts are saved to the shared cloud library (seen on every computer). */
  cloud?: boolean
}

export interface Brief {
  topic: string
  notes?: string
  category: CategoryId | 'auto'
  postType: PostType
  sources?: Source[]
  sourceDate?: string
  label: string
  /** Headline hook chosen on the Your Idea page (used word-for-word). */
  hook?: string
}

export type JobStatus = 'queued' | 'writing' | 'designing' | 'done' | 'error'

export interface Job {
  id: string
  group: string
  status: JobStatus
  error?: string
  image?: string
  base?: string // design without the logo (used for edits)
  post?: PostContent
  brief: Brief
  format: FormatId
  style: StyleId
  variation: number
  started: number
  finished?: number
  origin: 'wire' | 'idea' | 'link' | 'refine' | 'redesign' | 'chatgpt' | 'tamil'
  note?: string
  /** Carousel: all slides share a deck id; slide is 1-based. */
  deck?: string
  slide?: number
  slides?: number
  /** Saved to the cloud library. */
  synced?: boolean
  /** The code-built design (layout, colour, photo, words in English and Tamil). */
  design?: DesignSpec
  /** Language the post is drawn in. */
  lang?: DesignLang
}

export interface Kit {
  refs: string[]
  style: StyleId
  format: FormatId
  quality: 'standard' | 'high'
  perIdea: number
  showExtension: boolean
  showPoints: boolean
  extra: string
  /** Language of the words on new posts. */
  language: 'English' | 'Tamil'
}

export type DeskTab = 'wire' | 'link' | 'idea' | 'posts'
export type DeskMode = 'news' | 'social'

export interface DeskState {
  config: Config | null
  kit: Kit
  setKit: (patch: Partial<Kit>) => void

  // The wire
  desks: CategoryId[]
  setDesks: (d: CategoryId[]) => void
  ideas: Idea[]
  scanning: Partial<Record<CategoryId, 'running' | 'done' | 'error' | undefined>>
  scanErrors: Partial<Record<CategoryId, string>>
  sample: boolean
  scannedAt: number | null
  runWire: (count: number) => Promise<void>
  findMore: (dept: CategoryId) => Promise<void>
  moreLoading: CategoryId[]
  selected: string[]
  toggleIdea: (id: string) => void
  clearSelection: () => void

  // Posts
  jobs: Job[]
  createPosts: (briefs: Brief[], origin: Job['origin'], variations?: number) => void
  refine: (job: Job, instruction: string) => void
  redesign: (job: Job, post: PostContent) => void
  /** Redraw a post from an edited design (in place). */
  saveDesign: (job: Job, spec: DesignSpec, lang: DesignLang) => Promise<void>
  /** Same words, another layout and photo. */
  newLook: (job: Job) => Promise<void>
  removeJob: (id: string) => void
  /** Same design (or whole carousel), words translated to Tamil. */
  makeTamil: (job: Job) => void
  chatgptPrompt: (job: Job) => Promise<string>
  finishFromUpload: (job: Job, dataUrl: string) => Promise<void>

  tab: DeskTab
  setTab: (t: DeskTab) => void
  mode: DeskMode
  kitOpen: boolean
  setKitOpen: (o: boolean) => void
  toast: string | null
  notify: (m: string) => void
  aiIssue: string | null
  clearAiIssue: () => void
}

const Ctx = createContext<DeskState | null>(null)
export const useDesk = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('useDesk outside provider')
  return c
}

/* ---------------- Storage ---------------- */

const KEYS = { kit: 'boss.desk.kit.v1', desks: 'boss.desk.desks', wire: 'boss.desk.wire.v1', jobs: 'jobs.v1', cloudMigrated: 'boss.desk.cloud.migrated' }
const ls = {
  get(k: string) {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set(k: string, v: string | null) {
    try {
      if (v === null) localStorage.removeItem(k)
      else localStorage.setItem(k, v)
      return true
    } catch {
      return false
    }
  },
}

const DEFAULT_KIT: Kit = {
  refs: [],
  style: 'vibrant',
  format: 'portrait',
  quality: 'standard',
  perIdea: 1,
  showExtension: true,
  showPoints: true,
  extra: '',
  language: 'English',
}

const uid = () => Math.random().toString(36).slice(2, 10)

/* A tiny semaphore so we don't fire 20 image calls at once. */
function makeLimiter(max: number) {
  let active = 0
  const queue: (() => void)[] = []
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= max) await new Promise<void>((r) => queue.push(r))
    active++
    try {
      return await fn()
    } finally {
      active--
      queue.shift()?.()
    }
  }
}

/* ---------------- Provider ---------------- */

export function DeskProvider({ children, initialTab = 'wire', mode = 'news' }: { children: ReactNode; initialTab?: DeskTab; mode?: DeskMode }) {
  const [config, setConfig] = useState<Config | null>(null)
  const [kit, setKitState] = useState<Kit>(DEFAULT_KIT)
  const [desks, setDesksState] = useState<CategoryId[]>(CATEGORY_LIST.map((c) => c.id))
  const [ideas, setIdeas] = useState<Idea[]>([])
  const [scanning, setScanning] = useState<DeskState['scanning']>({})
  const [scanErrors, setScanErrors] = useState<DeskState['scanErrors']>({})
  const [sample, setSample] = useState(false)
  const [scannedAt, setScannedAt] = useState<number | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [jobs, setJobs] = useState<Job[]>([])
  const [tab, setTab] = useState<DeskState['tab']>(initialTab)
  const [kitOpen, setKitOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [aiIssue, setAiIssue] = useState<string | null>(null)

  const kitRef = useRef(kit)
  kitRef.current = kit
  const jobsRef = useRef<Job[]>([])
  jobsRef.current = jobs
  const loaded = useRef(false)
  const designLimit = useRef(makeLimiter(3))
  const writeLimit = useRef(makeLimiter(3))
  const researchLimit = useRef(makeLimiter(2))

  /* Load */
  useEffect(() => {
    fetch('/api/config')
      .then((r) => r.json())
      .then(setConfig)
      .catch(() => setConfig({ imageProvider: null, imageModel: 'none', textProvider: null }))
    try {
      const k = JSON.parse(ls.get(KEYS.kit) || 'null')
      if (k) setKitState({ ...DEFAULT_KIT, ...k, refs: [], style: normaliseStyle(k.style), perIdea: 1, quality: 'standard', extra: '' })
    } catch {}
    try {
      const d = JSON.parse(ls.get(KEYS.desks) || 'null')
      if (Array.isArray(d) && d.length) setDesksState(d)
    } catch {}
    try {
      const w = JSON.parse(ls.get(KEYS.wire) || 'null')
      if (w?.ideas) {
        setIdeas(w.ideas)
        setScannedAt(w.at ?? null)
        setSample(Boolean(w.sample))
      }
    } catch {}
    idbGet<Job[]>(KEYS.jobs).then((saved) => {
      if (Array.isArray(saved)) setJobs(saved.filter((j) => j.status === 'done'))
      loaded.current = true
      setLocalReady(true)
    })
  }, [])

  /* ---------- Cloud library: same posts on every computer ---------- */
  const [localReady, setLocalReady] = useState(false)
  const uploading = useRef(new Set<string>())
  const syncing = useRef(false)

  const pullCloud = useCallback(async () => {
    if (syncing.current) return
    syncing.current = true
    try {
      const res = await fetch('/api/library', { cache: 'no-store' })
      const data = (await res.json().catch(() => null)) as { enabled?: boolean; items?: { id: string; started: number }[] } | null
      if (!res.ok || !data?.enabled) return
      const remote = new Set((data.items || []).map((i) => i.id))
      const firstTime = ls.get(KEYS.cloudMigrated) !== '1'
      // Posts deleted on another computer disappear here too (unless they were never uploaded).
      setJobs((js) => js.filter((j) => j.status !== 'done' || remote.has(j.id) || !j.synced || firstTime))
      if (firstTime) ls.set(KEYS.cloudMigrated, '1')
      const have = new Set(jobsRef.current.map((j) => j.id))
      const missing = (data.items || []).filter((i) => !have.has(i.id)).slice(0, 60)
      const got: Job[] = []
      for (let i = 0; i < missing.length; i += 4) {
        const batch = await Promise.all(
          missing.slice(i, i + 4).map((m) =>
            fetch(`/api/library/${m.id}`, { cache: 'no-store' })
              .then((r) => (r.ok ? (r.json() as Promise<Job>) : null))
              .catch(() => null)
          )
        )
        got.push(...batch.filter((j): j is Job => Boolean(j && j.id && j.status === 'done')).map((j) => ({ ...j, synced: true })))
      }
      if (got.length) {
        setJobs((js) => {
          const ids = new Set(js.map((j) => j.id))
          return [...js, ...got.filter((j) => !ids.has(j.id))].sort((a, b) => b.started - a.started)
        })
      }
    } catch {
      // offline or cloud unavailable — local copies still work
    } finally {
      syncing.current = false
    }
  }, [])

  // Initial sync, then whenever the tab comes back into view and every few minutes.
  useEffect(() => {
    if (!localReady || !config?.cloud) return
    pullCloud()
    const onFocus = () => document.visibilityState === 'visible' && pullCloud()
    document.addEventListener('visibilitychange', onFocus)
    window.addEventListener('focus', onFocus)
    const t = setInterval(pullCloud, 3 * 60 * 1000)
    return () => {
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener('focus', onFocus)
      clearInterval(t)
    }
  }, [localReady, config?.cloud, pullCloud])

  // Upload every finished post that isn't in the cloud yet.
  useEffect(() => {
    if (!localReady || !config?.cloud) return
    for (const j of jobs) {
      if (j.status !== 'done' || j.synced || uploading.current.has(j.id)) continue
      uploading.current.add(j.id)
      fetch(`/api/library/${j.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...j, synced: true }) })
        .then((r) => {
          if (r.ok) setJobs((js) => js.map((x) => (x.id === j.id ? { ...x, synced: true } : x)))
        })
        .catch(() => {})
        .finally(() => uploading.current.delete(j.id))
    }
  }, [jobs, localReady, config?.cloud])

  /* Persist finished posts */
  useEffect(() => {
    if (!loaded.current) return
    idbSet(KEYS.jobs, jobs.filter((j) => j.status === 'done').slice(0, 60))
  }, [jobs])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 2800)
    return () => clearTimeout(t)
  }, [toast])

  const notify = useCallback((m: string) => setToast(m), [])


  const setKit = useCallback((patch: Partial<Kit>) => {
    setKitState((k) => {
      const next = { ...k, ...patch }
      if (!ls.set(KEYS.kit, JSON.stringify(next))) {
        // Too big (large references) — persist without images.
        ls.set(KEYS.kit, JSON.stringify({ ...next, refs: [] }))
      }
      return next
    })
  }, [])

  const setDesks = useCallback((d: CategoryId[]) => {
    setDesksState(d)
    ls.set(KEYS.desks, JSON.stringify(d))
  }, [])

  const api = useCallback(async <T,>(path: string, body: unknown): Promise<T> => {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    let data: T & { error?: string; code?: string }
    try {
      data = await res.json()
    } catch {
      throw new Error(res.status === 413 ? 'Upload too large — remove a reference image.' : `Server error (${res.status}). It may have timed out — try again.`)
    }
    if (!res.ok || data.error) {
      const err = new Error(data.error || `Request failed (${res.status})`) as Error & { code?: string }
      err.code = data.code
      if (data.code === 'billing' || data.code === 'key') setAiIssue(err.message)
      throw err
    }
    return data
  }, [])

  /* ---------- The wire ---------- */

  const runWire = useCallback(
    async (count: number) => {
      const chosen = desks.length ? desks : CATEGORY_LIST.map((c) => c.id)
      setIdeas((prev) => prev.filter((i) => !chosen.includes(i.department)))
      setSelected([])
      setScanErrors({})
      setAiIssue(null)
      setScanning(Object.fromEntries(chosen.map((d) => [d, 'running'])))
      let anySample = false
      let stop = false
      await Promise.all(
        chosen.map((d) =>
          researchLimit.current(async () => {
            if (stop) {
              setScanning((s) => ({ ...s, [d]: undefined }))
              return
            }
            try {
              const r = await api<{ ideas: Idea[]; sample?: boolean }>('/api/discover', { department: d, count })
              anySample = anySample || Boolean(r.sample)
              setIdeas((prev) => [...prev.filter((i) => i.department !== d), ...r.ideas])
              setScanning((s) => ({ ...s, [d]: 'done' }))
            } catch (e) {
              const code = (e as { code?: string }).code
              if (code === 'billing' || code === 'key') {
                stop = true
                setScanning((s) => ({ ...s, [d]: undefined }))
                return
              }
              setScanErrors((s) => ({ ...s, [d]: e instanceof Error ? e.message : 'Failed' }))
              setScanning((s) => ({ ...s, [d]: 'error' }))
            }
          })
        )
      )
      const at = Date.now()
      setSample(anySample)
      setScannedAt(at)
      setIdeas((all) => {
        ls.set(KEYS.wire, JSON.stringify({ ideas: all, at, sample: anySample }))
        return all
      })
    },
    [desks, api]
  )

  const [moreLoading, setMoreLoading] = useState<CategoryId[]>([])
  const ideasRef = useRef<Idea[]>([])
  ideasRef.current = ideas
  const findMore = useCallback(
    async (dept: CategoryId) => {
      setMoreLoading((m) => [...m, dept])
      try {
        const existing = ideasRef.current.filter((i) => i.department === dept)
        const exclude = existing.flatMap((i) => [i.topic, ...i.sources.map((s) => s.url)])
        const r = await api<{ ideas: Idea[] }>('/api/discover', { department: dept, count: 4, more: true, exclude })
        const known = new Set(existing.map((i) => i.topic.toLowerCase()))
        const fresh = r.ideas.filter((i) => !known.has(i.topic.toLowerCase()))
        if (!fresh.length) notify('No new stories found right now — try again later.')
        setIdeas((all) => {
          const next = [...all, ...fresh]
          ls.set(KEYS.wire, JSON.stringify({ ideas: next, at: Date.now(), sample: false }))
          return next
        })
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Couldn’t find more news')
      } finally {
        setMoreLoading((m) => m.filter((d) => d !== dept))
      }
    },
    [api, notify]
  )

  const toggleIdea = useCallback((id: string) => {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }, [])
  const clearSelection = useCallback(() => setSelected([]), [])

  /* ---------- Posts ---------- */

  const patchJob = useCallback((id: string, patch: Partial<Job>) => {
    setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...patch } : j)))
  }, [])

  /** Layouts and photos of the latest posts, newest first, so the next one looks different. */
  const looks = useRef<{ id: string; template: string; photo: string }[]>([])
  const recentLooks = useCallback((skip?: string) => {
    const seen = new Set(looks.current.map((l) => l.id))
    const saved = jobsRef.current.filter((j) => j.design && !seen.has(j.id)).map((j) => ({ id: j.id, template: j.design!.template, photo: j.design!.photo }))
    return [...looks.current, ...saved].filter((l) => l.id !== skip)
  }, [])

  /** A free stock photo that fits the post. One at a time, so two posts never get the same one. */
  const stockIds = useRef<string[]>([])
  const stockQueue = useRef<Promise<unknown>>(Promise.resolve())
  const stockFor = useCallback(
    (post: PostContent): Promise<Partial<DesignSpec> | null> => {
      const run = stockQueue.current.then(async () => {
        if (!(await stockIsReady())) return null
        const used = [...stockIds.current, ...jobsRef.current.map((j) => j.design?.stockId).filter((x): x is string => Boolean(x))]
        const { headline, support, points, category, scene, photoSearch } = post
        const { photo } = await api<{ photo: StockResult | null }>('/api/stock', { action: 'find', post: { headline, support, points, category, scene, photoSearch }, exclude: Array.from(new Set(used)) })
        if (!photo) return null
        stockIds.current.push(photo.id)
        return stockSpec(photo)
      })
      stockQueue.current = run.catch(() => undefined)
      return run.catch((e) => {
        console.error(e)
        return null // the photo library steps in
      })
    },
    [api]
  )

  /** Draws the post in the browser with the BOSS design templates (no AI image cost). */
  const design = useCallback(
    async (job: Job, post: PostContent, _deckRef?: string, spec?: DesignSpec): Promise<string | undefined> => {
      patchJob(job.id, { status: 'designing', post })
      try {
        const lang: DesignLang = job.lang ?? (post.language === 'Tamil' || kitRef.current.language === 'Tamil' ? 'ta' : 'en')
        let d = spec ?? job.design ?? postToDesign(post, { slide: job.slide, total: job.slides, variation: job.variation, tamil: lang === 'ta', recent: recentLooks(job.id) })
        looks.current = [{ id: job.id, template: d.template, photo: d.photo }, ...looks.current.filter((l) => l.id !== job.id)].slice(0, 60)
        if (!spec && !job.design && d.template !== 'stat' && d.template !== 'brief') d = { ...d, ...(await stockFor(post)) }
        const image = await renderDesign(d, lang, toDesignFormat(job.format))
        patchJob(job.id, { status: 'done', image, base: image, design: d, lang, finished: Date.now(), synced: false })
        return image
      } catch (e) {
        patchJob(job.id, { status: 'error', error: e instanceof Error ? e.message : 'Design failed' })
        return undefined
      }
    },
    [patchJob, recentLooks, stockFor]
  )

  const saveDesign = useCallback(
    async (job: Job, spec: DesignSpec, lang: DesignLang) => {
      const image = await renderDesign(spec, lang, toDesignFormat(job.format))
      const caption = (lang === 'ta' ? spec.ta?.caption : spec.en.caption) || job.post?.caption || ''
      patchJob(job.id, {
        image,
        base: image,
        design: spec,
        lang,
        status: 'done',
        finished: Date.now(),
        synced: false,
        post: job.post ? { ...job.post, caption, language: lang === 'ta' ? 'Tamil' : job.post.language === 'Tamil' ? undefined : job.post.language } : job.post,
      })
    },
    [patchJob]
  )

  /** Same words in another layout with another photo (free). */
  const newLook = useCallback(
    async (job: Job) => {
      if (!job.post) return
      const lang: DesignLang = job.lang ?? 'en'
      const spec = job.design ?? postToDesign(job.post, { slide: job.slide, total: job.slides, tamil: lang === 'ta' })
      const recent = [{ template: spec.template, photo: spec.photo }, ...recentLooks(job.id)]
      const look = pickLook(job.post, recent, { slide: job.slide, total: job.slides, again: true })
      const next = { ...spec, ...look, ...LIBRARY_PHOTO, cutout: false, ...(look.template === 'stat' || look.template === 'brief' ? {} : await stockFor(job.post)) }
      looks.current = [{ id: job.id, template: next.template, photo: next.photo }, ...looks.current.filter((l) => l.id !== job.id)].slice(0, 60)
      try {
        await saveDesign(job, next, lang)
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Couldn’t change the look')
      }
    },
    [saveDesign, recentLooks, notify, stockFor]
  )

  const createPosts = useCallback(
    (briefs: Brief[], origin: Job['origin'], variations?: number) => {
      const k = kitRef.current
      const n = Math.max(1, Math.min(4, variations ?? k.perIdea))
      const now = Date.now()
      const groups = briefs.map((brief) => {
        const group = uid()
        const js: Job[] = Array.from({ length: n }).map((_, v) => ({
          id: uid(),
          group,
          status: 'queued',
          brief,
          format: k.format,
          style: k.style,
          variation: v,
          started: now,
          origin,
        }))
        return { brief, js }
      })
      setJobs((prev) => [...groups.flatMap((g) => g.js), ...prev])
      setTab('posts')

      groups.forEach(({ brief, js }) => {
        js.forEach((j) => patchJob(j.id, { status: 'writing' }))
        writeLimit.current(() =>
          api<{ post: PostContent; slides?: PostContent[] }>('/api/generate-text', {
            topic: brief.topic,
            notes: brief.notes,
            category: brief.category,
            postType: brief.postType,
            sources: brief.sources,
            sourceDate: brief.sourceDate,
            hook: brief.hook,
            style: k.style,
            language: k.language,
          })
        )
          .then(async ({ post, slides }) => {
            // News with lots of content → the art director made a carousel.
            if (slides && slides.length > 1 && js.length === 1) {
              const cover = js[0]
              const deck = cover.group
              const rest: Job[] = slides.slice(1).map((_, i) => ({ ...cover, id: uid(), status: 'queued', deck, slide: i + 2, slides: slides.length }))
              setJobs((prev) => {
                const at = prev.findIndex((x) => x.id === cover.id)
                const next = prev.map((x) => (x.id === cover.id ? { ...x, deck, slide: 1, slides: slides.length } : x))
                next.splice(at + 1, 0, ...rest)
                return next
              })
              const ref = await design({ ...cover, deck, slide: 1, slides: slides.length }, slides[0])
              rest.forEach((j, i) => design(j, slides[i + 1], ref))
              return
            }
            js.forEach((j) => design(j, post))
          })
          .catch((e) => js.forEach((j) => patchJob(j.id, { status: 'error', error: e instanceof Error ? e.message : 'Writing failed' })))
      })
    },
    [api, design, patchJob]
  )

  const refine = useCallback(
    (src: Job, instruction: string) => {
      if (!src.post) return
      const lang: DesignLang = src.lang ?? 'en'
      const spec = src.design ?? postToDesign(src.post, { slide: src.slide, total: src.slides, variation: src.variation, tamil: lang === 'ta' })
      const job: Job = { ...src, id: uid(), status: 'designing', image: undefined, base: undefined, error: undefined, started: Date.now(), origin: 'refine', note: instruction, synced: false }
      setJobs((js) => [job, ...js])
      const fields = (lang === 'ta' ? spec.ta : spec.en) || spec.en
      api<{ fields: DesignFields; template?: DesignSpec['template']; photo?: string }>('/api/design-text', { mode: 'edit', fields, instruction, template: spec.template, photo: spec.photo })
        .then((r) => design(job, src.post!, undefined, { ...spec, [lang]: r.fields, ...(r.template ? { template: r.template } : {}), ...(r.photo ? { photo: r.photo, focus: PHOTO_FOCUS[r.photo] || '50% 40%', ...LIBRARY_PHOTO, cutout: false } : {}) }))
        .catch((e) => patchJob(job.id, { status: 'error', error: e instanceof Error ? e.message : 'Change failed' }))
    },
    [api, patchJob, design]
  )

  const redesign = useCallback(
    (src: Job, edited: PostContent) => {
      // Briefed posts: tell the designer exactly which words changed.
      let post = edited
      const before = src.post
      if (before?.art?.prompt) {
        const q = (x?: string) => `"${(x || '').replace(/\n/g, ' / ')}"`
        const changes = [
          before.headline !== edited.headline && `headline → ${q(edited.headline)}`,
          before.kicker !== edited.kicker && `small label → ${q(edited.kicker)}`,
          before.support !== edited.support && `supporting line → ${q(edited.support)}`,
          before.points.join('|') !== edited.points.join('|') && `facts → ${edited.points.map((p) => q(p)).join(', ')}`,
          before.cta !== edited.cta && `line above the phone → ${q(edited.cta)}`,
        ].filter(Boolean)
        if (changes.length) post = { ...edited, art: { ...before.art, prompt: `${before.art.prompt}\n\nTEXT CORRECTIONS FROM THE CLIENT (these override the text above): ${changes.join('; ')}.` } }
      }
      const job: Job = { ...src, id: uid(), status: 'designing', image: undefined, base: undefined, error: undefined, post, started: Date.now(), origin: 'redesign', note: 'Edited text', design: undefined, synced: false }
      setJobs((js) => [job, ...js])
      // A carousel slide keeps matching its set: use another finished slide as the style reference.
      const sibling = src.deck ? jobsRef.current.find((j) => j.deck === src.deck && j.id !== src.id && j.status === 'done' && j.base) : undefined
      // New words, same look.
      const old = src.design
      const lang: DesignLang = src.lang ?? 'en'
      const fresh = old && postToDesign(post, { tamil: lang === 'ta' })
      design(job, post, sibling?.base, old && fresh ? { ...old, en: lang === 'en' ? fresh.en : old.en, ta: lang === 'ta' ? fresh.ta : undefined } : undefined)
    },
    [design]
  )

  const removeJob = useCallback((id: string) => {
    setJobs((js) => js.filter((j) => j.id !== id))
    fetch(`/api/library/${id}`, { method: 'DELETE' }).catch(() => {})
  }, [])

  const makeTamil = useCallback(
    (src: Job) => {
      // A carousel is done as a whole set (latest version of each slide), same designs, Tamil words.
      const sources = src.deck ? latestSlides(jobsRef.current.filter((j) => j.deck === src.deck && j.status === 'done')) : [src]
      const deck = src.deck ? uid() : undefined
      const now = Date.now()
      const js: Job[] = sources.map((s) => ({ ...s, id: uid(), status: 'writing', image: undefined, base: undefined, error: undefined, started: now, finished: undefined, origin: 'tamil', note: 'Tamil version', deck, slide: deck ? s.slide : undefined, lang: 'ta', synced: false }))
      setJobs((prev) => [...js, ...prev])
      js.forEach((job, i) => {
        const from = sources[i]
        if (!from.post) return patchJob(job.id, { status: 'error', error: 'Nothing to translate yet.' })
        const spec = from.design ?? postToDesign(from.post, { slide: from.slide, total: from.slides, variation: from.variation })
        const ready = spec.ta && (from.lang === 'ta' || spec.ta.headline !== spec.en.headline)
        const words = ready ? Promise.resolve({ fields: spec.ta! }) : api<{ fields: DesignFields }>('/api/design-text', { mode: 'tamil', fields: spec.en })
        words
          .then(({ fields }) => design(job, { ...from.post!, language: 'Tamil', caption: fields.caption || from.post!.caption }, undefined, { ...spec, ta: fields }))
          .catch((e) => patchJob(job.id, { status: 'error', error: e instanceof Error ? e.message : 'Tamil version failed' }))
      })
    },
    [api, patchJob, design]
  )

  const chatgptPrompt = useCallback(
    async (job: Job) => {
      const k = kitRef.current
      const post = job.post
      if (!post) throw new Error('This post has no text yet.')
      const r = await api<{ prompt: string }>('/api/prompt', { post, style: job.style, format: job.format, showPoints: k.showPoints && post.points.length > 0, showExtension: k.showExtension })
      return r.prompt
    },
    [api]
  )

  const finishFromUpload = useCallback(
    async (src: Job, dataUrl: string) => {
      const r = await api<{ image: string; base: string }>('/api/finish', { image: dataUrl, format: src.format })
      const job: Job = { ...src, id: uid(), status: 'done', image: r.image, base: r.base, error: undefined, started: Date.now(), finished: Date.now(), origin: 'chatgpt', note: 'Made in ChatGPT' }
      setJobs((js) => [job, ...js.filter((j) => !(j.id === src.id && j.status === 'error'))])
    },
    [api]
  )

  const value = useMemo<DeskState>(
    () => ({
      config,
      kit,
      setKit,
      desks,
      setDesks,
      ideas,
      scanning,
      scanErrors,
      sample,
      scannedAt,
      runWire,
      findMore,
      moreLoading,
      selected,
      toggleIdea,
      clearSelection,
      jobs,
      createPosts,
      refine,
      redesign,
      saveDesign,
      newLook,
      removeJob,
      makeTamil,
      chatgptPrompt,
      finishFromUpload,
      tab,
      setTab,
      mode,
      kitOpen,
      setKitOpen,
      toast,
      notify,
      aiIssue,
      clearAiIssue: () => setAiIssue(null),
    }),
    [config, kit, setKit, desks, setDesks, ideas, scanning, scanErrors, sample, scannedAt, runWire, findMore, moreLoading, selected, toggleIdea, clearSelection, jobs, createPosts, refine, redesign, saveDesign, newLook, removeJob, makeTamil, chatgptPrompt, finishFromUpload, tab, mode, kitOpen, toast, notify, aiIssue]
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function ideaToBrief(i: Idea): Brief {
  return {
    topic: i.topic,
    notes: [i.summary, i.date ? `Date: ${i.date}` : '', i.whyNow, i.angle, i.facts?.length ? `\nKEY FACTS:\n${i.facts.map((f) => `- ${f}`).join('\n')}` : '', i.details ? `\nFROM THE ARTICLE:\n${i.details}` : ''].filter(Boolean).join(' '),
    category: i.department,
    postType: i.postType,
    sources: i.sources,
    sourceDate: i.date,
    label: i.topic,
  }
}

/** Newest finished version of each slide of a carousel, in slide order. */
export function latestSlides(js: Job[]): Job[] {
  const by = new Map<number, Job>()
  for (const j of js) {
    const n = j.slide ?? 1
    const cur = by.get(n)
    if (!cur || j.started > cur.started) by.set(n, j)
  }
  return Array.from(by.entries())
    .sort((a, b) => a[0] - b[0])
    .map((e) => e[1])
}
