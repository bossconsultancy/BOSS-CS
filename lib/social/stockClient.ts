'use client'

import type { DesignSpec } from './design/templates'

export interface StockResult {
  id: string
  image: string
  faces: number[][]
  credit: { name: string; url: string; site?: string }
}

/** Clears what belonged to the previous photo. */
export const LIBRARY_PHOTO: Partial<DesignSpec> = { faces: undefined, credit: undefined, stockId: undefined }

export const stockSpec = (p: StockResult): Partial<DesignSpec> => ({ photo: p.image, faces: p.faces, credit: p.credit, stockId: p.id, focus: '50% 35%', cutout: false })

let ready: Promise<boolean> | null = null
/** Is the free photo key set up? Asked once per visit. */
export function stockIsReady(): Promise<boolean> {
  ready ??= fetch('/api/stock', { cache: 'no-store' })
    .then((r) => r.json())
    .then((r) => Boolean(r.ready))
    .catch(() => {
      ready = null
      return false
    })
  return ready
}

export async function stockApi<T>(body: unknown): Promise<T> {
  const res = await fetch('/api/stock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.error) throw new Error(data.error || `Request failed (${res.status})`)
  return data as T
}
