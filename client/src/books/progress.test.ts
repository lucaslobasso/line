import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DebouncedProgress, flushOnHide, pagePercent, resumeIndex } from './progress'

describe('pagePercent', () => {
  it('runs from 0 at the first page to 1 at the last', () => {
    expect(pagePercent(0, 11)).toBe(0)
    expect(pagePercent(5, 11)).toBe(0.5)
    expect(pagePercent(10, 11)).toBe(1)
    expect(pagePercent(99, 11)).toBe(1)
    expect(pagePercent(0, 1)).toBe(1)
    expect(pagePercent(0, 0)).toBe(0)
  })
})

describe('resumeIndex', () => {
  const p = (locator: string, finished = false) => ({ locator, percent: 0.4, updatedAt: '', finished })
  it('opens at the saved page, clamped to the book', () => {
    expect(resumeIndex(p('3'), 10)).toBe(3)
    expect(resumeIndex(p('30'), 10)).toBe(9)
  })
  it('starts over when finished, missing or garbled', () => {
    expect(resumeIndex(p('3', true), 10)).toBe(0)
    expect(resumeIndex(null, 10)).toBe(0)
    expect(resumeIndex(p('epubcfi(/6/2)'), 10)).toBe(0)
    expect(resumeIndex(p('-4'), 10)).toBe(0)
    expect(resumeIndex(p('3'), 0)).toBe(0)
  })
})

describe('DebouncedProgress', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('sends only the latest report after the quiet period', () => {
    const send = vi.fn(() => Promise.resolve())
    const d = new DebouncedProgress(send, 1000)
    d.report({ locator: 'a', percent: 0.1, finished: false })
    d.report({ locator: 'b', percent: 0.2, finished: false })
    vi.advanceTimersByTime(999)
    expect(send).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ locator: 'b', percent: 0.2, finished: false })
  })

  it('sends a finished report at once and skips repeats', () => {
    const send = vi.fn(() => Promise.resolve())
    const d = new DebouncedProgress(send, 1000)
    d.report({ locator: 'z', percent: 1, finished: true })
    expect(send).toHaveBeenCalledTimes(1)
    d.report({ locator: 'z', percent: 1, finished: true })
    d.flush()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('flush sends what is pending now', () => {
    const send = vi.fn(() => Promise.resolve())
    const d = new DebouncedProgress(send, 1000)
    d.report({ locator: 'a', percent: 0.1, finished: false })
    d.flush()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('retries after a failed send', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined)
    const d = new DebouncedProgress(send, 1000)
    d.report({ locator: 'a', percent: 0.1, finished: false })
    d.flush()
    await Promise.resolve()
    await Promise.resolve()
    d.report({ locator: 'a', percent: 0.1, finished: false })
    d.flush()
    expect(send).toHaveBeenCalledTimes(2)
  })
})

describe('flushOnHide', () => {
  afterEach(() => vi.unstubAllGlobals())

  function fakePage() {
    const doc = new Map<string, () => void>()
    const win = new Map<string, () => void>()
    const state = { visibilityState: 'visible' }
    vi.stubGlobal('document', {
      get visibilityState() { return state.visibilityState },
      addEventListener: (t: string, f: () => void) => doc.set(t, f),
      removeEventListener: (t: string) => doc.delete(t),
    })
    vi.stubGlobal('window', {
      addEventListener: (t: string, f: () => void) => win.set(t, f),
      removeEventListener: (t: string) => win.delete(t),
    })
    return { doc, win, state }
  }

  it('flushes when the page is hidden or leaves, not when it becomes visible', () => {
    const page = fakePage()
    const flush = vi.fn()
    flushOnHide(flush)
    page.doc.get('visibilitychange')!()
    expect(flush).not.toHaveBeenCalled()
    page.state.visibilityState = 'hidden'
    page.doc.get('visibilitychange')!()
    expect(flush).toHaveBeenCalledTimes(1)
    page.win.get('pagehide')!()
    page.win.get('beforeunload')!()
    expect(flush).toHaveBeenCalledTimes(3)
  })

  it('removes its listeners', () => {
    const page = fakePage()
    const off = flushOnHide(() => undefined)
    expect(page.doc.size + page.win.size).toBe(3)
    off()
    expect(page.doc.size + page.win.size).toBe(0)
  })

  it('sends a pending debounced position at once', async () => {
    const page = fakePage()
    const sent: string[] = []
    const saver = new DebouncedProgress((p) => { sent.push(p.locator); return Promise.resolve() }, 60000)
    flushOnHide(() => saver.flush())
    saver.report({ locator: 'epubcfi(/6/4)', percent: 0.3, finished: false })
    expect(sent).toEqual([])
    page.state.visibilityState = 'hidden'
    page.doc.get('visibilitychange')!()
    expect(sent).toEqual(['epubcfi(/6/4)'])
  })
})
