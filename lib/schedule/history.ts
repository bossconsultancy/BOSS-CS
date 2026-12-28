import 'server-only'
import { findPage, findPages, graph, type MetaPage } from './instagram'
import type { ScheduleItem } from './types'

// Posts that are already on Instagram, however they got there, to show on the calendar.
// Asked live, one month at a time: nothing is stored, and Instagram's picture links expire anyway.

interface File_ {
  media_type?: string
  media_url?: string
  thumbnail_url?: string
}
interface Media extends File_ {
  id: string
  caption?: string
  media_product_type?: string
  timestamp: string
  permalink?: string
  children?: { data?: File_[] }
}
const FIELDS = 'id,caption,media_type,media_product_type,timestamp,permalink,thumbnail_url,media_url,children{media_type,media_url,thumbnail_url}'

const picture = (f: File_ | undefined) => f?.thumbnail_url || (f?.media_type === 'IMAGE' ? f.media_url : undefined)

function toItem(m: Media, page: MetaPage, main: boolean): ScheduleItem {
  const caption = m.caption || ''
  const video = m.media_type === 'VIDEO'
  const slides = m.children?.data || []
  const at = +new Date(m.timestamp)
  const line = caption.split('\n').map((l) => l.trim()).find(Boolean) || ''
  return {
    id: `ig-${m.id}`,
    history: true,
    created: at,
    updated: at,
    title: line.length > 80 ? `${line.slice(0, 80).replace(/\s+\S*$/, '')}…` : line || (video ? 'Reel' : slides.length ? 'Carousel' : 'Photo'),
    when: at,
    caption,
    media: [],
    count: slides.length || 1,
    hasVideo: video,
    account: page.ig,
    accountName: main ? undefined : page.username,
    thumb: picture(m) || picture(slides[0]),
    targets: { instagram: { state: 'done', as: video ? 'reel' : 'post', remoteId: m.id, link: m.permalink, at } },
  }
}

export async function loadHistory(from: number, to: number): Promise<{ items: ScheduleItem[]; missing: string[] }> {
  const pages = (await findPages()).filter((p) => p.ig)
  const missing: string[] = []
  const lists = await Promise.all(
    pages.map(async (page, i) => {
      const out: ScheduleItem[] = []
      try {
        let after: string | undefined
        for (let round = 0; round < 4; round++) {
          const r = await graph<{ data?: Media[]; paging?: { cursors?: { after?: string }; next?: string } }>(
            `${page.ig}/media`,
            { fields: FIELDS, limit: '50', since: String(Math.floor(from / 1000)), until: String(Math.ceil(to / 1000)), after },
            'GET',
            page.token
          )
          const items = (r.data || []).map((m) => toItem(m, page, i === 0))
          out.push(...items.filter((it) => it.when >= from && it.when < to))
          after = r.paging?.next ? r.paging.cursors?.after : undefined
          if (!after || !items.length || items[items.length - 1].when < from) break
        }
      } catch {
        missing.push(page.username || page.name) // the other accounts still show
      }
      return out
    })
  )
  return { items: lists.flat(), missing }
}

/** The files behind a post on Instagram, to use them again. Instagram leaves out videos with licensed music. */
export async function historyFiles(id: string, account?: string): Promise<{ type: 'image' | 'video'; url: string }[]> {
  const page = await findPage(account)
  const m = await graph<Media>(id, { fields: 'id,media_type,media_url,children{media_type,media_url}' }, 'GET', page.token)
  const list = m.children?.data?.length ? m.children.data : [m]
  if (list.some((f) => !f.media_url)) throw new Error('Instagram doesn’t hand out this video, usually because of its music.')
  return list.map((f) => ({ type: f.media_type === 'VIDEO' ? 'video' : 'image', url: f.media_url! }))
}
