'use client'

// Draws a design in a hidden frame and saves it as an image, in the browser (free: no AI image calls).
import { designHtml, FORMAT_SIZE, type DesignFormat, type DesignLang, type DesignSpec } from './templates'

type H2I = { toJpeg: (n: HTMLElement, o: object) => Promise<string>; toPng: (n: HTMLElement, o: object) => Promise<string> }

let queue: Promise<unknown> = Promise.resolve()

/** One render at a time, so many posts don't fight over fonts and memory. */
export function renderDesign(spec: DesignSpec, lang: DesignLang, fmt: DesignFormat, type: 'jpeg' | 'png' = 'jpeg'): Promise<string> {
  const run = queue.then(() => renderNow(spec, lang, fmt, type))
  queue = run.catch(() => undefined)
  return run
}

async function renderNow(spec: DesignSpec, lang: DesignLang, fmt: DesignFormat, type: 'jpeg' | 'png'): Promise<string> {
  const { w, h } = FORMAT_SIZE[fmt]
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = `position:fixed;left:-${w + 200}px;top:0;width:${w}px;height:${h}px;border:0;opacity:0;pointer-events:none`
  frame.srcdoc = designHtml(spec, lang, fmt, { exporter: true })
  document.body.appendChild(frame)
  try {
    const win = await new Promise<Window & { htmlToImage?: H2I }>((resolve, reject) => {
      const started = Date.now()
      const tick = () => {
        const w2 = frame.contentWindow as (Window & { htmlToImage?: H2I }) | null
        if (w2 && w2.document.title === 'done' && w2.htmlToImage) return resolve(w2)
        if (Date.now() - started > 30000) return reject(new Error('The design took too long to load. Check your connection and try again.'))
        setTimeout(tick, 60)
      }
      tick()
    })
    const body = win.document.body
    const opts = { width: w, height: h, pixelRatio: 1, quality: 0.93, backgroundColor: '#ffffff' }
    // The first pass warms up fonts and images inside html-to-image; the second is the clean one.
    await (type === 'png' ? win.htmlToImage!.toPng(body, opts) : win.htmlToImage!.toJpeg(body, opts)).catch(() => '')
    return await (type === 'png' ? win.htmlToImage!.toPng(body, opts) : win.htmlToImage!.toJpeg(body, opts))
  } finally {
    frame.remove()
  }
}
