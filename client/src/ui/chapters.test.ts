import { describe, expect, it } from 'vitest'
import type { Chapter } from '../api/types'
import { continueChapter, filterChapters, resumeTarget, selectionInfo, toggleAll, toggleSelected } from './chapters'

function ch(id: number, extra: Partial<Chapter> = {}): Chapter {
  return Object.assign({
    id, seriesId: 1, name: '', number: id, uploadDate: 0, sourceOrder: id, isRead: false, isBookmarked: false,
    isDownloaded: false, lastPageRead: 0, pageCount: 0, lastReadAt: 0, fetchedAt: 0,
  }, extra) as Chapter
}

describe('continueChapter', () => {
  it('is the oldest unread chapter', () => {
    expect(continueChapter([ch(3), ch(1, { isRead: true }), ch(2)])!.id).toBe(2)
    expect(continueChapter([ch(2), ch(1)])!.id).toBe(1)
    expect(continueChapter([])).toBeNull()
  })

  it('caught up: the chapter read last, not chapter 1', () => {
    const all = [ch(3, { isRead: true, lastReadAt: 300 }), ch(2, { isRead: true, lastReadAt: 200 }), ch(1, { isRead: true, lastReadAt: 100 })]
    expect(continueChapter(all)!.id).toBe(3)
    // Re-read an old one last: that one.
    all[2].lastReadAt = 400
    expect(continueChapter(all)!.id).toBe(1)
    // Marked read without reading (no read times): the newest.
    expect(continueChapter([ch(2, { isRead: true }), ch(1, { isRead: true })])!.id).toBe(2)
  })
})

describe('resumeTarget', () => {
  it('resumes an unfinished chapter where it was left', () => {
    expect(resumeTarget(ch(5, { lastPageRead: 3 }), [])).toEqual({ chapterId: 5, keepPlace: false })
  })

  it('continues a finished chapter with the next unread one', () => {
    const all = [ch(5, { isRead: true }), ch(6, { isRead: true }), ch(7), ch(8)]
    expect(resumeTarget(all[0], all)).toEqual({ chapterId: 7, keepPlace: false })
  })

  it('keeps the place in the newest chapter once it was finished (nothing after it)', () => {
    const last = ch(1201, { isRead: true, lastPageRead: 17, pageCount: 18 })
    const all = [last, ch(1200, { isRead: true })]
    expect(resumeTarget(last, all)).toEqual({ chapterId: 1201, keepPlace: true })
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
