import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adjacentChapters, buildSlots, buildSpreads, clampView, keyStep, lastPageOf, nearEnd, pageAtScroll, parseMode,
  preloadIndexes, progressFor, ProgressSaver, resumePage, slotOfPage, spreadOf, swipeStep, tapAction, zoomAt,
} from './paging'
import type { ProgressPatch } from './paging'

describe('spreads', () => {
  it('single mode shows one page at a time', () => {
    expect(buildSpreads(3, false)).toEqual([[0], [1], [2]])
  })

  it('double mode keeps the cover alone and pairs the rest', () => {
    expect(buildSpreads(6, true)).toEqual([[0], [1, 2], [3, 4], [5]])
    expect(buildSpreads(5, true, [], false)).toEqual([[0, 1], [2, 3], [4]])
  })

  it('wide pages stand alone, and so does a page whose partner is wide', () => {
    const aspects = [0.7, 0.7, 0.7, 1.4, 0.7, 0.7]
    expect(buildSpreads(6, true, aspects)).toEqual([[0], [1, 2], [3], [4, 5]])
    expect(buildSpreads(5, true, [0.7, 0.7, 1.5, 0.7, 0.7])).toEqual([[0], [1], [2], [3, 4]])
  })

  it('finds the spread of a page', () => {
    const s = buildSpreads(6, true)
    expect(spreadOf(s, 4)).toBe(2)
    expect(spreadOf(s, 99)).toBe(0)
  })

  it('handles empty chapters', () => {
    expect(buildSpreads(0, true)).toEqual([])
  })
})

describe('slots', () => {
  it('adds chapter cards around the pages', () => {
    const slots = buildSlots([[0], [1, 2]], true)
    expect(slots.map((s) => s.kind)).toEqual(['prev', 'pages', 'pages', 'next'])
    expect(slotOfPage(slots, 2)).toBe(2)
    expect(lastPageOf(slots[2])).toBe(2)
    expect(lastPageOf(slots[0])).toBe(-1)
  })

  it('omits the previous card for the first chapter', () => {
    const slots = buildSlots([[0]], false)
    expect(slots.map((s) => s.kind)).toEqual(['pages', 'next'])
    expect(slotOfPage(slots, 7)).toBe(0)
  })
})

describe('input', () => {
  it('left is next in RTL and previous in LTR', () => {
    expect(keyStep('left', 'rtl')).toBe(1)
    expect(keyStep('right', 'rtl')).toBe(-1)
    expect(keyStep('left', 'ltr')).toBe(-1)
    expect(keyStep('right', 'double-ltr')).toBe(1)
    expect(keyStep('left', 'double-rtl')).toBe(1)
  })

  it('up/down flip in paged modes and scroll in webtoon', () => {
    expect(keyStep('down', 'rtl')).toBe(1)
    expect(keyStep('up', 'ltr')).toBe(-1)
    expect(keyStep('down', 'webtoon')).toBe(0)
  })

  it('maps tap zones by direction', () => {
    expect(tapAction(10, 500, 900, 1200, 'rtl')).toBe('next')
    expect(tapAction(890, 500, 900, 1200, 'rtl')).toBe('prev')
    expect(tapAction(10, 500, 900, 1200, 'ltr')).toBe('prev')
    expect(tapAction(890, 500, 900, 1200, 'ltr')).toBe('next')
    expect(tapAction(450, 500, 900, 1200, 'rtl')).toBe('menu')
  })

  it('maps webtoon taps vertically', () => {
    expect(tapAction(450, 100, 900, 1200, 'webtoon')).toBe('prev')
    expect(tapAction(450, 1100, 900, 1200, 'webtoon')).toBe('next')
    expect(tapAction(10, 600, 900, 1200, 'webtoon')).toBe('menu')
  })

  it('swipes follow the reading direction', () => {
    expect(swipeStep(-120, 5, 'ltr')).toBe(1)
    expect(swipeStep(120, 5, 'ltr')).toBe(-1)
    expect(swipeStep(120, 5, 'rtl')).toBe(1)
    expect(swipeStep(-120, 5, 'rtl')).toBe(-1)
    expect(swipeStep(30, 0, 'rtl')).toBe(0)
    expect(swipeStep(80, 200, 'rtl')).toBe(0)
    expect(swipeStep(-200, 0, 'webtoon')).toBe(0)
  })

  it('parses stored modes', () => {
    expect(parseMode('webtoon')).toBe('webtoon')
    expect(parseMode('sideways')).toBe(null)
    expect(parseMode(3)).toBe(null)
  })
})

describe('progress', () => {
  it('marks read on the last page', () => {
    expect(progressFor(3, 10)).toEqual({ lastPageRead: 3, isRead: false })
    expect(progressFor(9, 10)).toEqual({ lastPageRead: 9, isRead: true })
    expect(progressFor(12, 10)).toEqual({ lastPageRead: 9, isRead: true })
  })

  it('resumes where it was left, or from the start once read', () => {
    expect(resumePage({ isRead: false, lastPageRead: 5 }, 20)).toBe(5)
    expect(resumePage({ isRead: true, lastPageRead: 19 }, 20)).toBe(0)
    expect(resumePage({ isRead: false, lastPageRead: 50 }, 20)).toBe(19)
  })

  it('opens a finished chapter where it was left when asked to keep the place (caught up)', () => {
    // One Piece ch. 1201: read, lastPageRead 17 of 18 pages.
    expect(resumePage({ isRead: true, lastPageRead: 17 }, 18, true)).toBe(17)
    expect(resumePage({ isRead: true, lastPageRead: 17 }, 18, false)).toBe(0)
    expect(resumePage({ isRead: true, lastPageRead: 40 }, 18, true)).toBe(17)
  })

  it('preloads ahead, then one behind', () => {
    expect(preloadIndexes(5, 10, 3)).toEqual([6, 7, 8, 4])
    expect(preloadIndexes(8, 10, 3, 0)).toEqual([9])
    expect(preloadIndexes(0, 10, 2)).toEqual([1, 2])
  })

  it('knows when the end is near', () => {
    expect(nearEnd(6, 10)).toBe(true)
    expect(nearEnd(5, 10)).toBe(false)
    expect(nearEnd(0, 0)).toBe(false)
  })
})

describe('chapters', () => {
  const chapters = [
    { id: 30, sourceOrder: 3 },
    { id: 10, sourceOrder: 1 },
    { id: 20, sourceOrder: 2 },
  ]
  it('finds neighbours in reading order', () => {
    expect(adjacentChapters(chapters, 20)).toEqual({ prev: { id: 10, sourceOrder: 1 }, next: { id: 30, sourceOrder: 3 } })
    expect(adjacentChapters(chapters, 10).prev).toBe(null)
    expect(adjacentChapters(chapters, 30).next).toBe(null)
    expect(adjacentChapters(chapters, 99)).toEqual({ prev: null, next: null })
  })
})

describe('webtoon', () => {
  const tops = [0, 1000, 2000, 3000]
  it('picks the page crossing the reading line', () => {
    expect(pageAtScroll(tops, 0, 800, 4000)).toBe(0)
    expect(pageAtScroll(tops, 700, 800, 4000)).toBe(1)
    expect(pageAtScroll(tops, 1700, 800, 4000)).toBe(2)
  })
  it('the bottom of the strip is the last page', () => {
    expect(pageAtScroll(tops, 3200, 800, 4000)).toBe(3)
    expect(pageAtScroll([], 0, 800, 0)).toBe(0)
  })
})

describe('zoom', () => {
  it('never zooms out below fit and keeps the page covering the screen', () => {
    expect(clampView({ scale: 0.5, x: 30, y: 30 }, 800, 1200)).toEqual({ scale: 1, x: 0, y: 0 })
    expect(clampView({ scale: 2, x: -2000, y: 50 }, 800, 1200)).toEqual({ scale: 2, x: -800, y: 0 })
  })

  it('zooms around the pinch point', () => {
    const v = zoomAt({ scale: 1, x: 0, y: 0 }, 2, 400, 600, 800, 1200)
    expect(v).toEqual({ scale: 2, x: -400, y: -600 })
    const back = zoomAt(v, 0.5, 400, 600, 800, 1200)
    expect(back).toEqual({ scale: 1, x: 0, y: 0 })
  })

  it('caps the zoom', () => {
    expect(zoomAt({ scale: 3, x: 0, y: 0 }, 5, 0, 0, 800, 1200).scale).toBe(4)
  })
})

describe('ProgressSaver', () => {
  let sent: { id: number; patch: ProgressPatch }[]
  let saver: ProgressSaver
  beforeEach(() => {
    vi.useFakeTimers()
    sent = []
    saver = new ProgressSaver((id, patch) => {
      sent.push({ id, patch })
      return Promise.resolve()
    }, 1000)
  })
  afterEach(() => vi.useRealTimers())

  it('debounces page flips into one request', () => {
    saver.report(1, 1, 10)
    saver.report(1, 2, 10)
    saver.report(1, 3, 10)
    expect(sent).toEqual([])
    vi.advanceTimersByTime(1000)
    expect(sent).toEqual([{ id: 1, patch: { lastPageRead: 3, isRead: false } }])
  })

  it('sends the last page at once and never un-reads afterwards', () => {
    saver.report(1, 9, 10)
    expect(sent).toEqual([{ id: 1, patch: { lastPageRead: 9, isRead: true } }])
    saver.report(1, 8, 10)
    vi.advanceTimersByTime(1000)
    expect(sent[1]).toEqual({ id: 1, patch: { lastPageRead: 8, isRead: true } })
  })

  it('keeps a known-read chapter read', () => {
    saver.knownRead(2)
    saver.report(2, 0, 10)
    saver.flush()
    expect(sent).toEqual([{ id: 2, patch: { lastPageRead: 0, isRead: true } }])
  })

  it('does not resend the position the server already has when a chapter is reopened', () => {
    saver.known(3, { lastPageRead: 17, isRead: true })
    saver.report(3, 17, 18)
    vi.advanceTimersByTime(1000)
    saver.flush()
    expect(sent).toEqual([])
    expect(saver.hasPending()).toBe(false)
    // Moving on is still saved, and a known-read chapter stays read.
    saver.report(3, 5, 18)
    expect(saver.hasPending()).toBe(true)
    saver.flush()
    expect(sent).toEqual([{ id: 3, patch: { lastPageRead: 5, isRead: true } }])
  })

  it('sends a pending page at once on flush (the page is hidden before the debounce)', () => {
    saver.report(1, 6, 10)
    saver.flush()
    expect(sent).toEqual([{ id: 1, patch: { lastPageRead: 6, isRead: false } }])
    vi.advanceTimersByTime(5000)
    expect(sent.length).toBe(1)
  })

  it('flushes when the chapter changes and skips duplicates', () => {
    saver.report(1, 4, 10)
    saver.report(2, 0, 5)
    expect(sent).toEqual([{ id: 1, patch: { lastPageRead: 4, isRead: false } }])
    saver.flush()
    saver.report(2, 0, 5)
    saver.flush()
    expect(sent.length).toBe(2)
  })
})
