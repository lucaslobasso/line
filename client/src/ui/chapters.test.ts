import { describe, expect, it } from 'vitest'
import type { Chapter } from '../api/types'
import { continueChapter, filterChapters, selectionInfo, toggleAll, toggleSelected } from './chapters'

function ch(id: number, extra: Partial<Chapter> = {}): Chapter {
  return Object.assign({
    id, seriesId: 1, name: '', number: id, uploadDate: 0, sourceOrder: id, isRead: false, isBookmarked: false,
    isDownloaded: false, lastPageRead: 0, pageCount: 0, lastReadAt: 0, fetchedAt: 0,
  }, extra) as Chapter
}

describe('continueChapter', () => {
  it('is the oldest unread chapter, else the first', () => {
    expect(continueChapter([ch(3), ch(1, { isRead: true }), ch(2)])!.id).toBe(2)
    expect(continueChapter([ch(2, { isRead: true }), ch(1, { isRead: true })])!.id).toBe(1)
    expect(continueChapter([])).toBeNull()
  })
})

describe('filterChapters', () => {
  const list = [ch(1, { isRead: true }), ch(2, { isBookmarked: true }), ch(3, { isDownloaded: true })]
  it('filters and orders', () => {
    expect(filterChapters(list, 'unread', true).map((c) => c.id)).toEqual([3, 2])
    expect(filterChapters(list, 'bookmarked', true).map((c) => c.id)).toEqual([2])
    expect(filterChapters(list, 'downloaded', false).map((c) => c.id)).toEqual([3])
    expect(filterChapters(list, 'all', false).map((c) => c.id)).toEqual([1, 2, 3])
  })
})

describe('selection', () => {
  it('toggles one and all', () => {
    expect(toggleSelected([1], 2)).toEqual([1, 2])
    expect(toggleSelected([1, 2], 1)).toEqual([2])
    expect(toggleAll([1], [1, 2, 3])).toEqual([1, 2, 3])
    expect(toggleAll([1, 2, 3], [1, 2, 3])).toEqual([])
    expect(toggleAll([], [])).toEqual([])
  })
  it('summarises what the bar can do', () => {
    const list = [ch(1, { isRead: true, isDownloaded: true }), ch(2)]
    expect(selectionInfo(list, [1])).toEqual({ count: 1, anyUnread: false, anyRead: true, anyDownloadable: false, anyDownloaded: true })
    expect(selectionInfo(list, [1, 2]).anyUnread).toBe(true)
    expect(selectionInfo(list, [9]).count).toBe(0)
  })
})
