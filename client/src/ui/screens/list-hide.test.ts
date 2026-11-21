import { describe, expect, it } from 'vitest'
import type { ChapterWithSeries, DownloadItem } from '../../api/types'
import { stateText, statusSignature, summarize, summaryText } from './downloads-view'
import {
  EMPTY_HISTORY, EMPTY_UPDATES, clearHistory, clearUpdates, removeHistory, removeUpdate, sanitizeHistory, sanitizeUpdates,
  visibleHistory, visibleUpdates,
} from './list-hide'

function item(id: number, seriesId: number, over: { fetchedAt?: number; lastReadAt?: number; isRead?: boolean; isDownloaded?: boolean; title?: string } = {}): ChapterWithSeries {
  return {
    chapter: {
      id, seriesId, name: 'Chapter ' + id, number: id, uploadDate: 0, sourceOrder: id, isRead: !!over.isRead, isBookmarked: false,
      isDownloaded: !!over.isDownloaded, lastPageRead: 0, pageCount: 0, lastReadAt: over.lastReadAt || 0, fetchedAt: over.fetchedAt || 0,
    },
    series: { id: seriesId, title: over.title || 'Series ' + seriesId } as ChapterWithSeries['series'],
  }
}

describe('updates hiding', () => {
  const items = [item(3, 1, { fetchedAt: 300 }), item(2, 1, { fetchedAt: 200, isRead: true, isDownloaded: true }), item(1, 2, { fetchedAt: 100 })]

  it('filters unread and downloaded', () => {
    expect(visibleUpdates(items, EMPTY_UPDATES, 'unread').map((i) => i.chapter.id)).toEqual([3, 1])
    expect(visibleUpdates(items, EMPTY_UPDATES, 'downloaded').map((i) => i.chapter.id)).toEqual([2])
  })
  it('clear hides what is listed; newer chapters appear again', () => {
    const h = clearUpdates(items, EMPTY_UPDATES)
    expect(visibleUpdates(items, h, 'all')).toEqual([])
    expect(visibleUpdates(items.concat([item(4, 1, { fetchedAt: 400 })]), h, 'all').map((i) => i.chapter.id)).toEqual([4])
  })
  it('removes single entries', () => {
    const h = removeUpdate(EMPTY_UPDATES, 2)
    expect(visibleUpdates(items, h, 'all').map((i) => i.chapter.id)).toEqual([3, 1])
    expect(removeUpdate(h, 2)).toBe(h)
  })
  it('reads bad storage as empty', () => {
    expect(sanitizeUpdates({ before: 'x', ids: [1, 'a'] } as never)).toEqual({ before: 0, ids: [1] })
  })
})

describe('history hiding', () => {
  const items = [item(5, 1, { lastReadAt: 500, title: 'Berserk' }), item(4, 2, { lastReadAt: 400, title: 'Vagabond' })]

  it('searches title and chapter, case-insensitively', () => {
    expect(visibleHistory(items, EMPTY_HISTORY, 'berS').map((i) => i.series.id)).toEqual([1])
    expect(visibleHistory(items, EMPTY_HISTORY, 'chapter 4').map((i) => i.series.id)).toEqual([2])
    expect(visibleHistory(items, EMPTY_HISTORY, '  ')).toHaveLength(2)
  })
  it('removes one series entry until it is read again', () => {
    const h = removeHistory(EMPTY_HISTORY, items[0])
    expect(visibleHistory(items, h, '').map((i) => i.series.id)).toEqual([2])
    expect(visibleHistory([item(6, 1, { lastReadAt: 600 })], h, '')).toHaveLength(1)
  })
  it('clears all', () => {
    const h = clearHistory(items, EMPTY_HISTORY)
    expect(visibleHistory(items, h, '')).toEqual([])
    expect(sanitizeHistory(null)).toEqual(EMPTY_HISTORY)
  })
})

describe('download queue view', () => {
  const dl = (state: DownloadItem['state'], progress = 0, tries = 0): DownloadItem => ({
    chapterId: 1, seriesId: 1, seriesTitle: 'S', coverPath: '', chapterName: 'C', chapterNumber: 1, progress, state, tries,
  })
  it('summarizes and words states', () => {
    const sum = summarize([dl('downloading', 0.4), dl('queued'), dl('error', 0, 3), dl('finished', 1)])
    expect(sum).toEqual({ pending: 2, downloading: 1, failed: 1, finished: 1 })
    expect(summaryText(sum, true)).toBe('2 in queue · 1 failed · 1 done')
    expect(summaryText(sum, false)).toBe('Paused · 2 in queue · 1 failed · 1 done')
    expect(summaryText(summarize([]), true)).toBe('Idle')
    expect(summaryText(summarize([]), false)).toBe('Idle')
    expect(stateText(dl('downloading', 0.456), true)).toBe('Downloading 46%')
    expect(stateText(dl('error', 0, 3), true)).toBe('Failed (3 tries)')
    expect(stateText(dl('queued'), false)).toBe('Paused')
  })
  it('signature changes with progress only when the shown percent changes', () => {
    const s = (p: number) => statusSignature({ running: true, items: [dl('downloading', p)] })
    expect(s(0.401)).toBe(s(0.404))
    expect(s(0.4)).not.toBe(s(0.5))
  })
})
