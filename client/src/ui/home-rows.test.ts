import { describe, expect, it } from 'vitest'
import type { Book, Chapter, ChapterWithSeries, Series } from '../api/types'
import { booksInProgress, chapterProgress, continueReading, recentUpdates, updateBadge } from './home-rows'
import { visibleHistory } from './screens/list-hide'

const series = (id: number, unread = 0): Series => ({
  id, sourceId: '1', title: 'S' + id, coverPath: '', inLibrary: true, initialized: true, genres: [], status: 'ONGOING', unreadCount: unread,
} as unknown as Series)
const chapter = (id: number, seriesId: number, patch: Partial<Chapter> = {}): Chapter => Object.assign({
  id, seriesId, name: 'Ch ' + id, number: id, uploadDate: 0, sourceOrder: id, isRead: false, isBookmarked: false,
  isDownloaded: false, lastPageRead: 0, pageCount: 0, lastReadAt: 0, fetchedAt: 0,
}, patch)
const item = (cid: number, sid: number, patch: Partial<Chapter> = {}, unread = 0): ChapterWithSeries =>
  ({ chapter: chapter(cid, sid, patch), series: series(sid, unread) })

describe('continueReading', () => {
  it('keeps unfinished chapters and series with unread chapters left', () => {
    const h = [item(1, 1), item(2, 2, { isRead: true }), item(3, 3, { isRead: true }, 4)]
    expect(continueReading(h).map((it) => it.series.id)).toEqual([1, 3])
  })

  it('skips what was removed or cleared from History (Home filters with visibleHistory first)', () => {
    const h = [item(1, 1, { lastReadAt: 500 }), item(2, 2, { lastReadAt: 400 }), item(3, 3, { lastReadAt: 100 })]
    // Series 2 removed at its current read time, everything up to 200 cleared.
    const hidden = { before: 200, series: { 2: 400 } }
    expect(continueReading(visibleHistory(h, hidden, '')).map((it) => it.series.id)).toEqual([1])
    // Reading series 2 again after the removal brings it back.
    const again = [item(1, 1, { lastReadAt: 500 }), item(4, 2, { lastReadAt: 600 })]
    expect(continueReading(visibleHistory(again, hidden, '')).map((it) => it.series.id)).toEqual([1, 2])
  })
})

describe('chapterProgress', () => {
  it('is the share of pages read, 0 when unknown or finished', () => {
    expect(chapterProgress(item(1, 1, { lastPageRead: 4, pageCount: 10 }))).toBeCloseTo(0.5)
    expect(chapterProgress(item(1, 1, { pageCount: 0 }))).toBe(0)
    expect(chapterProgress(item(1, 1, { isRead: true, pageCount: 10 }))).toBe(0)
  })
})

describe('recentUpdates', () => {
  it('shows each series once, its newest chapter, with a count of unread', () => {
    const r = recentUpdates([item(9, 1), item(8, 2), item(7, 1), item(6, 1)])
    expect(r.map((x) => [x.item.chapter.id, x.count])).toEqual([[9, 3], [8, 1]])
  })

  it('does not count read chapters: the badge clears once caught up', () => {
    // One Piece: 1201, 1200, 1199 fetched and all read (it showed "+3").
    const r = recentUpdates([item(1201, 1, { isRead: true }), item(58, 22), item(1200, 1, { isRead: true }), item(57, 22),
      item(1199, 1, { isRead: true }), item(56, 22, { isRead: true })])
    expect(r.map((x) => [x.item.chapter.id, x.count])).toEqual([[1201, 0], [58, 2]])
    expect(r.map((x) => updateBadge(x.count))).toEqual([undefined, '+2'])
  })

  it('opens the oldest unread new chapter, else the newest', () => {
    const r = recentUpdates([item(9, 1), item(8, 1, { isRead: true }), item(7, 1), item(6, 1, { isRead: true }), item(5, 2, { isRead: true })])
    expect(r.map((x) => x.open.chapter.id)).toEqual([7, 5])
  })

  it('labels the badge', () => {
    expect(updateBadge(0)).toBeUndefined()
    expect(updateBadge(1)).toBe('New')
    expect(updateBadge(3)).toBe('+3')
  })
})

describe('booksInProgress', () => {
  it('keeps started, unfinished books', () => {
    const b = (id: string, progress: Book['progress']): Book => ({ id, title: id, format: 'epub', folder: '', sizeBytes: 0, addedAt: '', pageCount: null, hasCover: false, progress })
    const p = (finished: boolean) => ({ locator: '', percent: 0.3, updatedAt: '', finished })
    expect(booksInProgress([b('a', p(false)), b('b', null), b('c', p(true))]).map((x) => x.id)).toEqual(['a'])
  })
})
