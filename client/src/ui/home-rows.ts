// The Home tab's rows, from data Line already loads elsewhere (no new server calls): what to pick
// and in which order. Pure, so it is unit-tested (home-rows.test.ts).

import type { Book, ChapterWithSeries, HistoryItem, Series } from '../api/types'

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

export interface RecentUpdate {
  /** The series' newest listed chapter (the card). */
  item: ChapterWithSeries
  /** How many of its listed chapters are still unread (the badge; 0 = caught up, no badge). */
  count: number
  /** What a tap opens: the oldest unread listed chapter, else the newest one. */
  open: ChapterWithSeries
}

/**
 * New chapters: the newest chapter of each series from the Updates list (input newest first, already
 * without what Clear / Remove hid there), with how many of its new chapters are unread. Only series
 * the reader was up to date with are listed: at least one unread new chapter, and no other unread
 * chapter (the series' total unread equals the unread new ones, so everything older is read).
 * A series with older unread chapters is mid-way and belongs in Continue reading. None = row hidden.
 */
export function recentUpdates(items: ChapterWithSeries[]): RecentUpdate[] {
  const out: RecentUpdate[] = []
  const at: { [seriesId: number]: number } = {}
  for (const it of items) {
    let i = at[it.series.id]
    if (i === undefined) {
      i = at[it.series.id] = out.length
      out.push({ item: it, count: 0, open: it })
    }
    if (!it.chapter.isRead) {
      const u = out[i]
      u.count++
      // Input is newest first: the last unread one seen is the oldest.
      u.open = it
    }
  }
  return out.filter((u) => u.count > 0 && u.item.series.unreadCount <= u.count).slice(0, ROW_MAX)
}

/** The badge on an Updates card: '+N' unread, 'New' for one, none when caught up. */
export function updateBadge(count: number): string | undefined {
  return count > 1 ? '+' + count : count === 1 ? 'New' : undefined
}

/** Books started and not finished on this profile (input: the "recent" list, newest first). */
export function booksInProgress(books: Book[]): Book[] {
  return books.filter((b) => !!b.progress && !b.progress.finished).slice(0, ROW_MAX)
}

export type ShelfEntry = { kind: 'manga'; series: Series; at: number } | { kind: 'book'; book: Book; at: number }

/** When a book was last touched (ms): its progress time, else when it was added; 0 if unparseable. */
export function bookTouched(b: Book): number {
  const t = Date.parse((b.progress && b.progress.updatedAt) || b.addedAt)
  const a = Date.parse(b.addedAt)
  return Math.max(isNaN(t) ? 0 : t, isNaN(a) ? 0 : a)
}

/** When a series was last touched (ms): last read, else when it was added to the library. */
export function seriesTouched(s: Series): number {
  return Math.max(s.lastReadAt || 0, s.inLibraryAt || 0)
}

/**
 * Bookshelf: every library series (finished ones too) and every book, most recently read / opened
 * first (manga: last read, else added to the library; books: progress updated, else added), capped.
 */
export function bookshelf(library: Series[], books: Book[]): ShelfEntry[] {
  const all: ShelfEntry[] = []
  for (const series of library) all.push({ kind: 'manga', series, at: seriesTouched(series) })
  for (const book of books) all.push({ kind: 'book', book, at: bookTouched(book) })
  // Stable: ties keep manga before books, then the input order.
  return all.map((e, i) => ({ e, i })).sort((a, b) => b.e.at - a.e.at || a.i - b.i).map((x) => x.e).slice(0, ROW_MAX)
}
