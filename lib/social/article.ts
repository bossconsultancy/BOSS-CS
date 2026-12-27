import 'server-only'

// Reads the real article behind a news item (free, no AI) so posts can carry
// concrete facts instead of just a headline.

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

async function get(url: string, ms = 7000, init: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': UA, 'Accept-Language': 'en-CA,en;q=0.9', ...(init.headers || {}) } })
  } finally {
    clearTimeout(t)
  }
}

/** Google News RSS links are wrapped; decode them to the publisher's URL. */
export async function resolveNewsUrl(url: string): Promise<string> {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return url
  }
  if (!u.hostname.endsWith('news.google.com')) return url
  const id = u.pathname.split('/').pop()
  if (!id) return url
  try {
    const page = await get(`https://news.google.com/rss/articles/${id}?hl=en-CA&gl=CA&ceid=CA:en`)
    const html = await page.text()
    const sg = html.match(/data-n-a-sg="([^"]+)"/)?.[1]
    const ts = html.match(/data-n-a-ts="([^"]+)"/)?.[1]
    if (!sg || !ts) return page.url && !page.url.includes('news.google.com') ? page.url : url
    const inner = `["garturlreq",[["X","X",["X","X"],null,null,1,1,"US:en",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],"${id}",${ts},"${sg}"]`
    const body = 'f.req=' + encodeURIComponent(JSON.stringify([[['Fbv4je', inner]]]))
    const res = await get('https://news.google.com/_/DotsSplashUi/data/batchexecute', 7000, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body,
    })
    const text = await res.text()
    const chunk = text.split('\n\n')[1]
    if (!chunk) return url
    const parsed = JSON.parse(chunk)
    const payload = JSON.parse(parsed[0][2])
    return typeof payload?.[1] === 'string' ? payload[1] : url
  } catch {
    return url
  }
}

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#8217;|&rsquo;/g, '’')
    .replace(/&#8220;|&ldquo;/g, '“')
    .replace(/&#8221;|&rdquo;/g, '”')
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#8212;|&mdash;/g, '—')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))

const BOILER = /cookie|subscribe|newsletter|sign up|advertis|all rights reserved|javascript|log in|your browser|follow us|share this|click here|related:/i

const tidy = (h: string) => decode(h.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim()

/** The story text many newsrooms put in the page for search engines. */
function structuredBody(html: string): string {
  let best = ''
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (o: unknown): void => {
        if (Array.isArray(o)) return o.forEach(walk)
        if (!o || typeof o !== 'object') return
        for (const [k, v] of Object.entries(o)) {
          if (k === 'articleBody' && typeof v === 'string' && v.length > best.length) best = v
          else if (typeof v === 'object') walk(v)
        }
      }
      walk(JSON.parse(m[1].trim()))
    } catch {}
  }
  return tidy(best)
}

export function pageTitle(html: string): string {
  const m = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=(["'])([\s\S]*?)\1/i)?.[2] || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ''
  return tidy(m).replace(/\s+[|–-]\s+[^|–-]{2,30}$/, '').slice(0, 160)
}

/** Main text of an article page: description, paragraphs, lists and tables (that's where fees and conditions are). */
export function extractText(html: string, max = 3000): string {
  const ld = structuredBody(html)
  const clean = html.replace(/<(script|style|nav|footer|aside|form|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ')
  const meta =
    clean.match(/<meta[^>]+(?:property|name)=["'](?:og:description|description)["'][^>]+content=(["'])([\s\S]*?)\1/i)?.[2] ||
    clean.match(/<meta[^>]+content=(["'])([\s\S]*?)\1[^>]+(?:property|name)=["'](?:og:description|description)["']/i)?.[2] ||
    ''
  // The biggest article block is the story; small ones are "read next" cards.
  const blocks = [...clean.matchAll(/<article[\s\S]*?<\/article>/gi)].map((m) => m[0]).concat(clean.match(/<main[\s\S]*<\/main>/i)?.[0] || [])
  const scope = blocks.sort((a, b) => (b.match(/<p[\s>]/gi)?.length || 0) - (a.match(/<p[\s>]/gi)?.length || 0))[0] || clean
  const paras = Array.from(scope.matchAll(/<(p|li|tr|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi))
    .map((m) => {
      const kind = m[1].toLowerCase()
      const t = tidy(kind === 'tr' ? m[2].replace(/<\/t[dh]>/gi, ' | ') : m[2]).replace(/(\s*\|\s*)+$/, '')
      if (BOILER.test(t)) return ''
      if (kind === 'p') return t.length > 40 ? t : ''
      if (/^h/.test(kind)) return t.length > 8 && t.length < 120 ? `## ${t}` : ''
      // Lists: keep real ones, not menus made only of links.
      const linked = tidy((m[2].match(/<a\b[\s\S]*?<\/a>/gi) || []).join(' ')).length
      return t.length > 12 && t.length < 400 && linked < t.length * 0.8 ? `- ${t}` : ''
    })
    .filter(Boolean)
  const seen = new Set<string>()
  const page = [tidy(meta), ...paras].filter((p) => p && !/\bosap\b|student loans?/i.test(p) && !seen.has(p) && seen.add(p))
  const parts = ld.length > page.join('\n').length * 1.3 ? [tidy(meta), ...(ld.match(/[^.!?]+[.!?]+(\s|$)/g) || [ld])].filter((p) => !/\bosap\b|student loans?/i.test(p)) : page
  let out = ''
  for (const p of parts) {
    if (out.length + p.length > max) break
    out += (out ? '\n' : '') + p.trim()
  }
  return out
}

/** Fetches article details; returns '' if the page can't be read (paywall, blocked, timeout). */
export async function articleDetails(url: string, max = 3000): Promise<{ url: string; text: string; title?: string }> {
  const real = await resolveNewsUrl(url)
  try {
    if (/(^|\.)news\.google\.com$/.test(new URL(real).hostname)) return { url: real, text: '' }
    const res = await get(real, 8000)
    if (!res.ok || !(res.headers.get('content-type') || '').includes('html')) return { url: real, text: '' }
    const html = await res.text()
    return { url: res.url || real, text: extractText(html, max), title: pageTitle(html) }
  } catch {
    return { url: real, text: '' }
  }
}
