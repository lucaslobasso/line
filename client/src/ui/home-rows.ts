// The Home tab's rows, from data Line already loads elsewhere (no new server calls): what to pick
// and in which order. Pure, so it is unit-tested (home-rows.test.ts).

import type { Book, ChapterWithSeries, HistoryItem } from '../api/types'

/** Cards per row. */
export const ROW_MAX = 16

/**
 * Continue reading: history entries (newest first, one per series) still in progress, i.e. the
 * chapter is unfinished or the series has unread chapters left.
 */
export function continueReading(history: HistoryItem[]): HistoryItem[] {
  return history.filter((it) => !it.chapter.isRead || it.series.unreadCount > 0).slice(0, ROW_MAX)
}

/** 0..1 through the chapter, 0 when the page count is unknown or it is finished. */
export function chapterProgress(it: HistoryItem): number {
  const c = it.chapter
  if (c.isRead || !(c.pageCount > 0)) return 0
  const p = (c.lastPageRead + 1) / c.pageCount
  return p > 1 ? 1 : p
}

/**
 * Recent updates: the newest chapter of each series from the Updates list (input newest first,
 * already without what Clear / Remove hid there), with how many new chapters that series has.
 */
export function recentUpdates(items: ChapterWithSeries[]): { item: ChapterWithSeries; count: number }[] {
  const out: { item: ChapterWithSeries; count: number }[] = []
  const at: { [seriesId: number]: number } = {}
  for (const it of items) {
    const i = at[it.series.id]
    if (i !== undefined) {
      out[i].count++
      continue
    }
    if (out.length >= ROW_MAX) continue
    at[it.series.id] = out.length
    out.push({ item: it, count: 1 })
  }
  return out
}

/** Books started and not finished on this profile (input: the "recent" list, newest first). */
export function booksInProgress(books: Book[]): Book[] {
  return books.filter((b) => !!b.progress && !b.progress.finished).slice(0, ROW_MAX)
}
