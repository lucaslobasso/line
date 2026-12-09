// Series page logic as pure functions (tested in chapters.test.ts): which chapter to continue
// with, chapter filters, and multi-select.

import type { Chapter } from '../api/types'

export type ChapterFilter = 'all' | 'unread' | 'bookmarked' | 'downloaded'

/**
 * The chapter to continue with: the oldest unread one. Caught up (everything read): the chapter
 * read last, which the reader opens where it was left (`keepPlace`), not chapter 1 or its first
 * page. Nothing at all: null.
 */
export function continueChapter(chapters: Chapter[]): Chapter | null {
  const asc = chapters.slice().sort((a, b) => a.sourceOrder - b.sourceOrder)
  const unread = asc.filter((c) => !c.isRead)
  if (unread.length) return unread[0]
  let last: Chapter | null = null
  for (const c of asc) if (!last || c.lastReadAt >= last.lastReadAt) last = c
  return last
}

/**
 * Resuming from a History entry (also Home's Continue reading): an unfinished chapter opens where
 * it was left; a finished one continues with the next unread chapter after it, like Mihon. With
 * none after it (the newest chapter was finished), the finished chapter opens where it was left
 * (its last page) instead of from the start.
 */
export function resumeTarget(current: Chapter, chapters: Chapter[]): { chapterId: number; keepPlace: boolean } {
  if (!current.isRead) return { chapterId: current.id, keepPlace: false }
  const next = chapters.filter((c) => c.sourceOrder > current.sourceOrder && !c.isRead)
    .sort((a, b) => a.sourceOrder - b.sourceOrder)[0]
  return next ? { chapterId: next.id, keepPlace: false } : { chapterId: current.id, keepPlace: true }
}

export function filterChapters(all: Chapter[], filter: ChapterFilter, newestFirst: boolean): Chapter[] {
  return all
    .filter((c) => filter === 'all' || (filter === 'unread' && !c.isRead) || (filter === 'bookmarked' && c.isBookmarked) ||
      (filter === 'downloaded' && c.isDownloaded))
    .sort((a, b) => (newestFirst ? b.sourceOrder - a.sourceOrder : a.sourceOrder - b.sourceOrder))
}

export function toggleSelected(selected: number[], id: number): number[] {
  return selected.indexOf(id) >= 0 ? selected.filter((x) => x !== id) : selected.concat([id])
}

/** Select all; when everything shown is already selected, clear instead. */
export function toggleAll(selected: number[], shown: number[]): number[] {
  return shown.length > 0 && shown.every((id) => selected.indexOf(id) >= 0) ? [] : shown.slice()
}

export interface SelectionInfo {
  count: number
  anyUnread: boolean
  anyRead: boolean
  anyDownloadable: boolean
  anyDownloaded: boolean
}

export function selectionInfo(all: Chapter[], selected: number[]): SelectionInfo {
  const cs = all.filter((c) => selected.indexOf(c.id) >= 0)
  return {
    count: cs.length,
    anyUnread: cs.some((c) => !c.isRead),
    anyRead: cs.some((c) => c.isRead),
    anyDownloadable: cs.some((c) => !c.isDownloaded),
    anyDownloaded: cs.some((c) => c.isDownloaded),
  }
}
