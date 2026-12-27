'use client'

// Full-screen editor for a code-built post: every word, the layout, colour, photo, icons and size,
// with a live preview. Saving redraws the post in the browser (no AI image cost).
import { createPortal } from 'react-dom'
import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORY_LIST, type FormatId } from '@/lib/social/brand'
import { readFileAsDataURL, shrink } from '@/lib/social/clientImage'
import { LIBRARY_PHOTO, stockApi, stockIsReady, stockSpec, type StockResult } from '@/lib/social/stockClient'
import { PHOTO_FOCUS, postToDesign } from '@/lib/social/design/fromPost'
import { renderDesign } from '@/lib/social/design/render'
import {
  designHtml, emptyFields, FORMAT_SIZE, ICON_NAMES, isWide, PHOTO_LIBRARY, photoUrl, TEMPLATES,
  type DesignFields, type DesignFormat, type DesignLang, type DesignSpec,
} from '@/lib/social/design/templates'
import { useDesk, type Job } from './store'

export const toDesignFormat = (f: FormatId): DesignFormat => (f === 'square' ? 'square' : f === 'story' ? 'story' : 'ig_post')

function slug(s: string) {
  return (s.replace(/[[\]{}]/g, '').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).slice(0, 5).join('-') || 'post').slice(0, 60)
}

export default function DesignEditor({ job, onClose }: { job: Job; onClose: () => void }) {
  const { saveDesign, notify } = useDesk()
  const [spec, setSpec] = useState<DesignSpec>(() => job.design ?? postToDesign(job.post!, { slide: job.slide, total: job.slides, variation: job.variation, tamil: job.lang === 'ta' }))
  const [lang, setLang] = useState<DesignLang>(job.lang ?? 'en')
  const [fmt, setFmt] = useState<DesignFormat>(toDesignFormat(job.format))
  const [busy, setBusy] = useState('')
  const [ask, setAsk] = useState('')
  const [err, setErr] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const f: DesignFields = { ...emptyFields(), ...((lang === 'ta' ? spec.ta : spec.en) || {}) }
  const setF = (patch: Partial<DesignFields>) => setSpec((s) => ({ ...s, [lang]: { ...emptyFields(), ...((lang === 'ta' ? s.ta : s.en) || s.en), ...patch } }))
  const setS = (patch: Partial<DesignSpec>) => setSpec((s) => ({ ...s, ...patch }))

  /* ---------- live preview ---------- */
  const [html, setHtml] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setHtml(designHtml(spec, lang, fmt)), 200)
    return () => clearTimeout(t)
  }, [spec, lang, fmt])
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.4)
  const size = FORMAT_SIZE[fmt]
  useEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setScale(Math.min((el.clientWidth - 32) / size.w, (el.clientHeight - 32) / size.h))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [size.w, size.h])

  /* ---------- AI help ---------- */
  async function post<T>(body: unknown): Promise<T> {
    const res = await fetch('/api/design-text', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.error) throw new Error(data.error || `Request failed (${res.status})`)
    return data as T
  }
  async function writeTamil() {
    setBusy('tamil')
    setErr('')
    try {
      const r = await post<{ fields: DesignFields }>({ mode: 'tamil', fields: spec.en })
      setSpec((s) => ({ ...s, ta: r.fields }))
      setLang('ta')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Tamil version failed')
    } finally {
      setBusy('')
    }
  }
  async function askAi() {
    if (!ask.trim()) return
    setBusy('ask')
    setErr('')
    try {
      const r = await post<{ fields: DesignFields; template?: DesignSpec['template']; photo?: string }>({ mode: 'edit', fields: f, instruction: ask, template: spec.template, photo: spec.photo })
      setSpec((s) => ({ ...s, [lang]: r.fields, ...(r.template ? { template: r.template } : {}), ...(r.photo ? { photo: r.photo, focus: PHOTO_FOCUS[r.photo] || '50% 40%', ...LIBRARY_PHOTO, cutout: false } : {}) }))
      setAsk('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'That change didn’t work')
    } finally {
      setBusy('')
    }
  }

  /** Puts a photo in, then finds the faces so the crop keeps them whole. */
  async function withFaces(photo: string) {
    setS({ ...LIBRARY_PHOTO, photo, focus: '50% 35%', cutout: false })
    const r = await stockApi<{ faces: number[][] }>({ action: 'faces', image: await shrink(photo, 800) }).catch(() => ({ faces: [] }))
    setSpec((s) => (s.photo === photo ? { ...s, faces: r.faces } : s))
  }

  /* ---------- free stock photos ---------- */
  const [stock, setStock] = useState(false)
  const [find, setFind] = useState(job.post?.photoSearch?.[0] || '')
  const [hits, setHits] = useState<{ id: string; thumb: string; alt: string; by: string }[]>([])
  useEffect(() => { stockIsReady().then(setStock) }, [])
  async function searchStock() {
    if (!find.trim()) return
    setBusy('stock')
    setErr('')
    try {
      const r = await stockApi<{ photos: typeof hits }>({ action: 'search', q: find })
      setHits(r.photos)
      if (!r.photos.length) setErr('No photos found. Try simpler words.')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The photo search failed')
    } finally {
      setBusy('')
    }
  }
  async function pickStock(id: string) {
    setBusy(`use-${id}`)
    setErr('')
    try {
      const r = await stockApi<{ photo: StockResult }>({ action: 'use', id })
      setS(stockSpec(r.photo))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'That photo couldn’t be used')
    } finally {
      setBusy('')
    }
  }

  /** A new photo of this post's own scene (uses OpenAI credit, so only when asked for). */
  async function aiPhoto() {
    const scene = job.post?.scene?.trim()
    if (!scene) return setErr('This post has no photo idea saved. Pick or upload a photo.')
    setBusy('photo')
    setErr('')
    try {
      const prompt = `Candid documentary photograph for a Canadian services company. Scene: ${scene}. The people are South Asian (Sri Lankan Tamil or Indian) Canadians with natural, unposed expressions, looking at each other or at what they are doing. Shot on a 35mm lens in soft natural light with real skin texture and true colours. Choose the real place this scene would happen in; avoid a boardroom table and a skyline window unless the scene needs them. Faces in the middle of the frame with space around them. No text, letters, signs, logos, watermarks or brand names anywhere.`
      const res = await fetch('/api/image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.image) throw new Error(data.error || 'The photo didn’t come through')
      await withFaces(await shrink(data.image, 1400))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The photo didn’t come through')
    } finally {
      setBusy('')
    }
  }

  /* ---------- save and download ---------- */
  async function save() {
    setBusy('save')
    setErr('')
    try {
      await saveDesign(job, spec, lang)
      notify('Post updated')
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Saving failed')
    } finally {
      setBusy('')
    }
  }
  async function download(which: DesignFormat[]) {
    setBusy('download')
    setErr('')
    try {
      for (const k of which) {
        const url = await renderDesign(spec, lang, k, 'png')
        const a = document.createElement('a')
        a.href = url
        a.download = `BOSS CS - ${slug(f.headline)} - ${FORMAT_SIZE[k].label.replace(/[^A-Za-z0-9 ]/g, '')} - ${lang.toUpperCase()}.png`
        a.click()
        await new Promise((r) => setTimeout(r, 400))
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Download failed')
    } finally {
      setBusy('')
    }
  }
  async function onPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const png = file.type === 'image/png'
      const data = await shrink(await readFileAsDataURL(file), 1600, png)
      if (png) setS({ ...LIBRARY_PHOTO, photo: data, focus: '50% 40%', cutout: true })
      else await withFaces(data)
    } catch {
      setErr('Couldn’t read that photo.')
    }
  }

  const [fx, fy] = useMemo(() => {
    const m = /(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%/.exec(spec.focus || '')
    return m ? [+m[1], +m[2]] : [50, 40]
  }, [spec.focus])

  const list = (key: 'chips' | 'items', n: number, label: string) => (
    <div>
      <span className="label">{label}</span>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="mb-2 flex gap-2">
          <input value={f[key][i] ?? ''} onChange={(e) => { const a = Array.from({ length: n }, (_, j) => f[key][j] ?? ''); a[i] = e.target.value; while (a.length && !a[a.length - 1]) a.pop(); setF({ [key]: a } as Partial<DesignFields>) }} className="input flex-1" placeholder={`${label.replace(/s$/, '')} ${i + 1}`} />
          {key === 'chips' && <IconPick value={spec.icons[i]} onChange={(v) => { const ic = [...spec.icons]; ic[i] = v; setS({ icons: ic }) }} />}
        </div>
      ))}
    </div>
  )

  // On the page body, so the top bar never covers the editor.
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-paper text-ink lg:flex-row">
      <aside className="order-2 w-full overflow-y-auto border-r border-rule bg-paper px-5 pb-10 pt-5 lg:order-1 lg:h-full lg:w-[440px]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="meta text-muted">Edit post</div>
            <h2 className="font-display text-[24px] font-[600] leading-tight">Design and words</h2>
          </div>
          <button onClick={onClose} className="btn-line h-9 w-9 p-0" aria-label="Close">✕</button>
        </div>

        <div className="mt-4 flex gap-1 rounded-full border border-rule bg-card p-1 text-[13px]">
          {(['en', 'ta'] as DesignLang[]).map((l) => (
            <button key={l} onClick={() => (l === 'ta' && !spec.ta ? writeTamil() : setLang(l))} className={`flex-1 rounded-full px-3 py-1.5 font-semibold ${lang === l ? 'bg-ink text-paper' : 'text-muted hover:text-ink'}`}>
              {l === 'en' ? 'English' : busy === 'tamil' ? 'Writing Tamil…' : spec.ta ? 'Tamil' : 'Tamil (write with AI)'}
            </button>
          ))}
        </div>

        <div className="mt-5 rounded-2xl border border-rule bg-card p-3">
          <span className="label">Ask for a change</span>
          <div className="flex gap-2">
            <input value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && askAi()} className="input flex-1" placeholder="e.g. shorter headline, mention evening classes" />
            <button onClick={askAi} disabled={!!busy || !ask.trim()} className="btn-ink px-4">{busy === 'ask' ? '…' : 'Change'}</button>
          </div>
        </div>

        <span className="label mt-5">Layout</span>
        <div className="grid grid-cols-2 gap-2">
          {TEMPLATES.map((t) => (
            <button key={t.id} onClick={() => setS({ template: t.id })} className={`rounded-xl border bg-card px-3 py-2 text-left ${spec.template === t.id ? 'border-ink ring-2 ring-ink' : 'border-rule hover:border-ink'}`}>
              <div className="text-[13.5px] font-semibold">{t.name}</div>
              <div className="text-[11.5px] leading-snug text-muted">{t.use}</div>
            </button>
          ))}
        </div>

        <span className="label mt-5">Department colour</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORY_LIST.map((c) => (
            <button key={c.id} title={c.short} onClick={() => setS({ color: c.primary })} className={`h-8 w-8 rounded-full border-2 ${spec.color.toLowerCase() === c.primary.toLowerCase() ? 'border-ink' : 'border-white'}`} style={{ background: c.primary }} />
          ))}
          <input type="color" value={spec.color} onChange={(e) => setS({ color: e.target.value.toUpperCase() })} className="h-8 w-10 cursor-pointer rounded border border-rule" title="Any colour" />
        </div>

        <span className="label mt-5">Photo</span>
        {stock && (
          <div className="mb-3">
            <div className="flex gap-2">
              <input value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && searchStock()} className="input flex-1" placeholder="Search free photos" />
              <button onClick={searchStock} disabled={!!busy || !find.trim()} className="btn-ink px-4">{busy === 'stock' ? '…' : 'Search'}</button>
            </div>
            {hits.length > 0 && (
              <div className="mt-2 grid max-h-[330px] grid-cols-4 gap-1.5 overflow-y-auto">
                {hits.map((p) => (
                  <button key={p.id} title={`${p.alt} (${p.by})`} onClick={() => pickStock(p.id)} disabled={!!busy} className={`aspect-square overflow-hidden rounded-lg border-2 ${spec.stockId === p.id ? 'border-ink' : 'border-transparent'} ${busy === `use-${p.id}` ? 'animate-pulse' : ''}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.thumb} alt={p.alt} className="h-full w-full object-cover" loading="lazy" />
                  </button>
                ))}
              </div>
            )}
            <p className="mt-1.5 text-[12px] text-muted">Free photos from <a href="https://pixabay.com" target="_blank" rel="noreferrer" className="underline">Pixabay</a> and <a href="https://www.pexels.com" target="_blank" rel="noreferrer" className="underline">Pexels</a></p>
          </div>
        )}
        <div className="grid grid-cols-4 gap-1.5">
          {PHOTO_LIBRARY.map((p) => (
            <button key={p.id} title={p.label} onClick={() => setS({ ...LIBRARY_PHOTO, photo: p.id, cutout: false, focus: PHOTO_FOCUS[p.id] || '50% 40%' })} className={`aspect-square overflow-hidden rounded-lg border-2 ${spec.photo === p.id ? 'border-ink' : 'border-transparent'}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photoUrl(p.id)} alt={p.label} className="h-full w-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
          <button onClick={aiPhoto} disabled={!!busy} title="Uses OpenAI credit" className="btn-line px-3 py-1.5">{busy === 'photo' ? 'Making a photo…' : 'New AI photo'}</button>
          <button onClick={() => fileRef.current?.click()} className="btn-line px-3 py-1.5">Upload a photo</button>
          <button onClick={() => setS({ ...LIBRARY_PHOTO, photo: '' })} className="btn-line px-3 py-1.5">No photo</button>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={spec.cutout} onChange={(e) => setS({ cutout: e.target.checked })} /> Cut-out person (transparent PNG)</label>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onPhoto} />
        </div>
        {spec.photo && !spec.cutout ? (
          <div className="mt-2 grid grid-cols-2 gap-3 text-[12px] text-muted">
            <label>Move left / right<input type="range" min={0} max={100} value={fx} onChange={(e) => setS({ focus: `${e.target.value}% ${fy}%`, faces: [] })} className="w-full" /></label>
            <label>Move up / down<input type="range" min={0} max={100} value={fy} onChange={(e) => setS({ focus: `${fx}% ${e.target.value}%`, faces: [] })} className="w-full" /></label>
          </div>
        ) : null}

        <div className="my-5 rule-double" />
        <label className="label">Small label</label>
        <input value={f.eyebrow} onChange={(e) => setF({ eyebrow: e.target.value })} className="input" />
        <label className="label mt-4">Headline</label>
        <textarea value={f.headline} onChange={(e) => setF({ headline: e.target.value })} rows={2} className="input text-lg" />
        <p className="mt-1 text-[12px] text-muted">Put [square brackets] round the word shown in italic colour, and {'{curly}'} round a word shown in a solid pill.</p>

        {spec.template !== 'cta' && (
          <>
            <label className="label mt-4">Line under the headline</label>
            <textarea value={f.sub} onChange={(e) => setF({ sub: e.target.value })} rows={2} className="input" />
          </>
        )}
        {(spec.template === 'hero' || spec.template === 'cta' || isWide(spec.template)) && <div className="mt-4">{list('chips', isWide(spec.template) ? 5 : 3, 'Facts')}</div>}
        {spec.template === 'stat' && (
          <div className="mt-4">
            <span className="label">Big number</span>
            <div className="flex gap-2">
              <input value={f.stat?.value ?? ''} onChange={(e) => setF({ stat: { value: e.target.value, label: f.stat?.label ?? '' } })} className="input w-[130px]" placeholder="$1,205" />
              <input value={f.stat?.label ?? ''} onChange={(e) => setF({ stat: { value: f.stat?.value ?? '', label: e.target.value } })} className="input flex-1" placeholder="What it means" />
            </div>
          </div>
        )}
        {spec.template === 'list' && <div className="mt-4">{list('items', 5, 'Points')}</div>}
        {spec.template === 'cards' && (
          <div className="mt-4">
            <span className="label">Cards</span>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="mb-2 rounded-xl border border-rule bg-card p-2">
                <div className="flex gap-2">
                  <input value={f.cards[i]?.title ?? ''} onChange={(e) => { const c = [0, 1, 2, 3].map((j) => f.cards[j] ?? { title: '', text: '' }); c[i] = { ...c[i], title: e.target.value }; setF({ cards: c.filter((x) => x.title || x.text) }) }} className="input flex-1" placeholder={`Card ${i + 1} title`} />
                  <IconPick value={spec.icons[i]} onChange={(v) => { const ic = [...spec.icons]; ic[i] = v; setS({ icons: ic }) }} />
                </div>
                <input value={f.cards[i]?.text ?? ''} onChange={(e) => { const c = [0, 1, 2, 3].map((j) => f.cards[j] ?? { title: '', text: '' }); c[i] = { ...c[i], text: e.target.value }; setF({ cards: c.filter((x) => x.title || x.text) }) }} className="input mt-1.5" placeholder="Short line" />
              </div>
            ))}
            <label className="label mt-2">Note beside the photo</label>
            <input value={f.note?.title ?? ''} onChange={(e) => setF({ note: { title: e.target.value, text: f.note?.text ?? '' } })} className="input mb-1.5" placeholder="Title" />
            <input value={f.note?.text ?? ''} onChange={(e) => setF({ note: { title: f.note?.title ?? '', text: e.target.value } })} className="input" placeholder="Text" />
          </div>
        )}
        <label className="label mt-4">Caption (for the post text, not on the image)</label>
        <textarea value={f.caption} onChange={(e) => setF({ caption: e.target.value })} rows={4} className="input text-sm" />

        {err && <div className="mt-4 rounded-xl bg-live/10 px-3 py-2 text-sm">{err}</div>}
      </aside>

      <section className="order-1 flex min-h-[50vh] flex-1 flex-col bg-night lg:order-2">
        <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-3 text-[13px] text-white">
          {(Object.keys(FORMAT_SIZE) as DesignFormat[]).map((k) => (
            <button key={k} onClick={() => setFmt(k)} className={`rounded-full px-3 py-1.5 ${fmt === k ? 'bg-paper font-semibold text-ink' : 'bg-white/10 hover:bg-white/20'}`}>{FORMAT_SIZE[k].label}</button>
          ))}
          <div className="ml-auto flex gap-2">
            <button onClick={() => download([fmt])} disabled={!!busy} className="btn-ghost-night px-4 py-1.5 text-xs">{busy === 'download' ? 'Saving…' : 'Download this size'}</button>
            <button onClick={() => download(Object.keys(FORMAT_SIZE) as DesignFormat[])} disabled={!!busy} className="btn-ghost-night px-4 py-1.5 text-xs">All 4 sizes</button>
            <button onClick={save} disabled={!!busy} className="btn bg-paper px-5 py-1.5 text-xs text-ink">{busy === 'save' ? 'Saving…' : 'Save to post'}</button>
          </div>
        </div>
        <div ref={box} className="relative flex flex-1 items-center justify-center overflow-hidden">
          <div style={{ width: size.w * scale, height: size.h * scale }} className="overflow-hidden rounded-xl shadow-2xl">
            {html ? <iframe title="Preview" srcDoc={html} style={{ width: size.w, height: size.h, border: 0, transform: `scale(${scale})`, transformOrigin: '0 0' }} /> : null}
          </div>
        </div>
      </section>
    </div>,
    document.body
  )
}

function IconPick({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  return (
    <select value={value || 'check'} onChange={(e) => onChange(e.target.value)} className="input w-[104px] px-2 text-[13px]" title="Icon">
      {ICON_NAMES.map((n) => <option key={n} value={n}>{n}</option>)}
    </select>
  )
}
