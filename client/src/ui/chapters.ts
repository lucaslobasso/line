// Series page logic as pure functions (tested in chapters.test.ts): which chapter to continue
// with, chapter filters, and multi-select.

import type { Chapter } from '../api/types'

export type ChapterFilter = 'all' | 'unread' | 'bookmarked' | 'downloaded'

/** The chapter to continue with: the oldest unread one, or the first. */
export function continueChapter(chapters: Chapter[]): Chapter | null {
  const asc = chapters.slice().sort((a, b) => a.sourceOrder - b.sourceOrder)
  const unread = asc.filter((c) => !c.isRead)
  return unread[0] || asc[0] || null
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
