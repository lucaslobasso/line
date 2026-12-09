// Pure helpers shared by the book readers: locators, percent, resume, debounced saving.

import type { BookProgress } from '../api/types'

/** 0..1 for a 0-based page of `count`: the first page is 0, the last is 1. */
export function pagePercent(page: number, count: number): number {
  if (count <= 1) return count === 1 ? 1 : 0
  return Math.max(0, Math.min(1, page / (count - 1)))
}

/** The page to open: the saved page index, or the start when the book was finished / unreadable. */
export function resumeIndex(progress: BookProgress | null | undefined, count: number): number {
  if (!progress || progress.finished || count <= 0) return 0
  const n = parseInt(progress.locator, 10)
  if (isNaN(n) || n < 0) return 0
  return Math.min(n, count - 1)
}

/**
 * Calls `flush` as soon as the page is hidden or going away (tab switch, PWA backgrounded or
 * killed, navigation), before a debounce can fire; the progress request is sent with keepalive so
 * it survives the page. Returns the remover.
 */
export function flushOnHide(flush: () => void): () => void {
  const onVisibility = () => { if (document.visibilityState === 'hidden') flush() }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', flush)
  window.addEventListener('beforeunload', flush)
  return () => {
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', flush)
    window.removeEventListener('beforeunload', flush)
  }
}

export interface BookProgressPatch {
  locator: string
  percent: number
  finished: boolean
}

/**
 * Debounced sender for locators that are not page numbers (EPUB CFIs): the latest report is sent
 * after `delay` ms of quiet, a finished one at once. Identical consecutive reports are skipped.
 */
export class DebouncedProgress {
  private timer: ReturnType<typeof setTimeout> | null = null
  private pending: BookProgressPatch | null = null
  private last = ''

  constructor(private readonly send: (p: BookProgressPatch) => Promise<unknown>, private readonly delay = 1200) {}

  report(p: BookProgressPatch): void {
    this.pending = p
    if (p.finished) {
      this.flush()
      return
    }
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), this.delay)
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    const p = this.pending
    this.pending = null
    if (!p) return
    const key = p.locator + '|' + p.finished
    if (key === this.last) return
    this.last = key
    this.send(p).then(undefined, () => { this.last = '' })
  }
}
