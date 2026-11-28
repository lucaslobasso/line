// What Updates and History hide. Suwayomi has no "clear" for either list (updates are every
// recently fetched chapter, history is the chapters' read times), so removal is remembered in the Line
// companion (`/api/state`, shared by every device, localStorage as cache; see ui/synced-core.ts): a cut-off time plus single entries. Anything new (fetched or read after the
// cut-off) shows up again by itself.

import type { ChapterWithSeries } from '../../api/types'

export interface UpdatesHidden {
  /** Chapters fetched at or before this (ms) are hidden. */
  before: number
  /** Chapter ids removed one by one. */
  ids: number[]
}

/** History entries are per series: series id -> read time (ms) of the entry that was removed. */
export interface HistoryHidden {
  before: number
  series: { [id: number]: number }
}

export const EMPTY_UPDATES: UpdatesHidden = { before: 0, ids: [] }
export const EMPTY_HISTORY: HistoryHidden = { before: 0, series: {} }

export type UpdatesFilter = 'all' | 'unread' | 'downloaded'

export function fetchedAt(it: ChapterWithSeries): number {
  return it.chapter.fetchedAt || it.chapter.uploadDate
}

export function visibleUpdates(items: ChapterWithSeries[], hidden: UpdatesHidden, filter: UpdatesFilter): ChapterWithSeries[] {
  return items.filter((it) => {
    if (fetchedAt(it) <= hidden.before || hidden.ids.indexOf(it.chapter.id) >= 0) return false
    if (filter === 'unread') return !it.chapter.isRead
    if (filter === 'downloaded') return it.chapter.isDownloaded
    return true
  })
}

/** Hides everything listed now. The cut-off is the newest listed time, so server and device clocks never matter. */
export function clearUpdates(items: ChapterWithSeries[], hidden: UpdatesHidden): UpdatesHidden {
  let before = hidden.before
  for (const it of items) before = Math.max(before, fetchedAt(it))
  return { before, ids: [] }
}

export function removeUpdate(hidden: UpdatesHidden, chapterId: number): UpdatesHidden {
  if (hidden.ids.indexOf(chapterId) >= 0) return hidden
  // Keep the list bounded: the cut-off hides the old ones anyway.
  return { before: hidden.before, ids: hidden.ids.concat([chapterId]).slice(-500) }
}

/** Case-insensitive match on series title and chapter name; blank matches everything. */
export function matchesQuery(it: ChapterWithSeries, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return it.series.title.toLowerCase().indexOf(q) >= 0 || it.chapter.name.toLowerCase().indexOf(q) >= 0
}

export function visibleHistory(items: ChapterWithSeries[], hidden: HistoryHidden, query: string): ChapterWithSeries[] {
  return items.filter((it) => {
    const read = it.chapter.lastReadAt
    if (read <= hidden.before) return false
    const at = hidden.series[it.series.id]
    if (at != null && read <= at) return false
    return matchesQuery(it, query)
  })
}

export function clearHistory(items: ChapterWithSeries[], hidden: HistoryHidden): HistoryHidden {
  let before = hidden.before
  for (const it of items) before = Math.max(before, it.chapter.lastReadAt)
  return { before, series: {} }
}

export function removeHistory(hidden: HistoryHidden, it: ChapterWithSeries): HistoryHidden {
  const series: { [id: number]: number } = {}
  for (const k in hidden.series) series[k] = hidden.series[k]
  series[it.series.id] = it.chapter.lastReadAt
  return { before: hidden.before, series }
}

/** Reads a stored value defensively (hand-edited or older storage). */
export function sanitizeUpdates(v: Partial<UpdatesHidden> | null): UpdatesHidden {
  return {
    before: v && typeof v.before === 'number' ? v.before : 0,
    ids: v && Array.isArray(v.ids) ? v.ids.filter((n) => typeof n === 'number') : [],
  }
}

export function sanitizeHistory(v: Partial<HistoryHidden> | null): HistoryHidden {
  const series: { [id: number]: number } = {}
  if (v && v.series && typeof v.series === 'object') {
    for (const k in v.series) if (typeof v.series[k] === 'number') series[k] = v.series[k]
  }
  return { before: v && typeof v.before === 'number' ? v.before : 0, series }
}
