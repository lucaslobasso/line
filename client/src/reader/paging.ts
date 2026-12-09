// The reader's arithmetic, kept free of DOM and timers-in-components so it can be tested:
// spreads for double-page mode, what a key / tap / swipe means in each reading direction,
// progress to report, which pages to preload, the next and previous chapter, and pinch-zoom
// bounds.

export type ReaderMode = 'rtl' | 'ltr' | 'double-rtl' | 'double-ltr' | 'webtoon'

export const READER_MODES: ReaderMode[] = ['rtl', 'ltr', 'double-rtl', 'double-ltr', 'webtoon']

export const MODE_LABEL: { [m in ReaderMode]: string } = {
  rtl: 'Right to left',
  ltr: 'Left to right',
  'double-rtl': 'Double page (RTL)',
  'double-ltr': 'Double page (LTR)',
  webtoon: 'Webtoon',
}

export function isRtl(mode: ReaderMode): boolean {
  return mode === 'rtl' || mode === 'double-rtl'
}

export function isDouble(mode: ReaderMode): boolean {
  return mode === 'double-rtl' || mode === 'double-ltr'
}

export function isPaged(mode: ReaderMode): boolean {
  return mode !== 'webtoon'
}

export function parseMode(v: unknown): ReaderMode | null {
  return typeof v === 'string' && READER_MODES.indexOf(v as ReaderMode) >= 0 ? (v as ReaderMode) : null
}

// ---- spreads --------------------------------------------------------------------------

/** Width / height above which a page is a spread on its own (a two-page scan). */
export const WIDE_ASPECT = 1.15

/**
 * Groups page indexes into what is shown at once. Single mode: one page each. Double mode:
 * pairs, except the cover (page 0, when `coverAlone`) and wide pages, which stand alone, and
 * a page whose partner would be wide. `aspects[i]` is width/height, undefined while unknown
 * (treated as a normal page; the spreads are rebuilt as images load).
 */
export function buildSpreads(count: number, double: boolean, aspects: (number | undefined)[] = [], coverAlone = true): number[][] {
  const out: number[][] = []
  if (!double) {
    for (let i = 0; i < count; i++) out.push([i])
    return out
  }
  const wide = (i: number) => {
    const a = aspects[i]
    return typeof a === 'number' && a > WIDE_ASPECT
  }
  let i = 0
  if (coverAlone && count > 0) {
    out.push([0])
    i = 1
  }
  while (i < count) {
    if (wide(i) || i + 1 >= count || wide(i + 1)) {
      out.push([i])
      i += 1
    } else {
      out.push([i, i + 1])
      i += 2
    }
  }
  return out
}

/** Index of the spread that shows `page` (0 when not found). */
export function spreadOf(spreads: number[][], page: number): number {
  for (let i = 0; i < spreads.length; i++) if (spreads[i].indexOf(page) >= 0) return i
  return 0
}

// ---- slots: what one flip moves between ------------------------------------------------

/** A spread of pages, or the "chapter boundary" card before the first / after the last page. */
export type Slot =
  | { kind: 'pages'; pages: number[] }
  | { kind: 'prev' }
  | { kind: 'next' }

/** A "Previous chapter" card only when there is one; the "Next" card always (it says "last chapter"). */
export function buildSlots(spreads: number[][], hasPrev: boolean): Slot[] {
  const slots: Slot[] = []
  if (hasPrev) slots.push({ kind: 'prev' })
  for (const s of spreads) slots.push({ kind: 'pages', pages: s })
  slots.push({ kind: 'next' })
  return slots
}

/** The slot showing `page`. */
export function slotOfPage(slots: Slot[], page: number): number {
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]
    if (s.kind === 'pages' && s.pages.indexOf(page) >= 0) return i
  }
  for (let i = 0; i < slots.length; i++) if (slots[i].kind === 'pages') return i
  return 0
}

/** The highest page a slot shows, or -1 for a chapter card. */
export function lastPageOf(slot: Slot | undefined): number {
  if (!slot || slot.kind !== 'pages') return -1
  return slot.pages[slot.pages.length - 1]
}

// ---- input ------------------------------------------------------------------------------

export type Step = 1 | -1 | 0

/**
 * Arrow keys in paged modes. Left/right follow the reading direction (in RTL, left is the
 * next page, as in a printed manga); down/up are always next/previous. Webtoon scrolls with
 * up/down itself, but left/right still change pages.
 */
export function keyStep(key: 'left' | 'right' | 'up' | 'down', mode: ReaderMode): Step {
  if (key === 'up') return mode === 'webtoon' ? 0 : -1
  if (key === 'down') return mode === 'webtoon' ? 0 : 1
  const forward = isRtl(mode) ? 'left' : 'right'
  return key === forward ? 1 : -1
}

export type TapAction = 'prev' | 'next' | 'menu'

/**
 * Tap zones. Paged: the outer thirds turn the page (left = next in RTL), the middle opens the
 * menu. Webtoon: the top third scrolls back, the bottom third forward, the middle the menu.
 */
export function tapAction(x: number, y: number, width: number, height: number, mode: ReaderMode): TapAction {
  if (mode === 'webtoon') {
    if (y < height / 3) return 'prev'
    if (y > (height * 2) / 3) return 'next'
    return 'menu'
  }
  const third = width / 3
  if (x >= third && x <= width - third) return 'menu'
  const left = x < third
  if (isRtl(mode)) return left ? 'next' : 'prev'
  return left ? 'prev' : 'next'
}

/**
 * A horizontal swipe in paged modes: dragging the page towards the reading direction's
 * start reveals the next page (swipe left in LTR, swipe right in RTL). Mostly-vertical or
 * short movements are not swipes.
 */
export function swipeStep(dx: number, dy: number, mode: ReaderMode, threshold = 50): Step {
  if (mode === 'webtoon') return 0
  if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy) * 1.5) return 0
  const next = isRtl(mode) ? dx > 0 : dx < 0
  return next ? 1 : -1
}

// ---- progress ------------------------------------------------------------------------

export interface ProgressPatch {
  lastPageRead: number
  isRead: boolean
}

/** What to tell Suwayomi when `page` (0-based) of `count` is on screen: read at the last page. */
export function progressFor(page: number, count: number): ProgressPatch {
  const p = Math.max(0, Math.min(page, count - 1))
  return { lastPageRead: p, isRead: count > 0 && p >= count - 1 }
}

/**
 * Where to open a chapter: where it was left, or the start when it was finished (re-reading it,
 * like Mihon). `keepPlace`: a finished chapter opens where it was left too: resuming a series
 * whose last chapter is read and has nothing after it (caught up) lands on the page it ended on.
 */
export function resumePage(ch: { isRead: boolean; lastPageRead: number }, count: number, keepPlace = false): number {
  if ((ch.isRead && !keepPlace) || count <= 0) return 0
  return Math.max(0, Math.min(ch.lastPageRead, count - 1))
}

/** Pages to fetch ahead of time: `ahead` after the current one, then `behind` before it. */
export function preloadIndexes(current: number, count: number, ahead: number, behind = 1): number[] {
  const out: number[] = []
  for (let i = 1; i <= ahead; i++) if (current + i < count) out.push(current + i)
  for (let i = 1; i <= behind; i++) if (current - i >= 0) out.push(current - i)
  return out
}

/** Start loading the next chapter's pages this close to the end. */
export function nearEnd(page: number, count: number, within = 3): boolean {
  return count > 0 && page >= count - 1 - within
}

// ---- chapters --------------------------------------------------------------------------

export interface OrderedChapter {
  id: number
  sourceOrder: number
}

/** The previous and next chapter in reading order (sourceOrder ascending = oldest first). */
export function adjacentChapters<T extends OrderedChapter>(chapters: T[], currentId: number): { prev: T | null; next: T | null } {
  const sorted = chapters.slice().sort((a, b) => a.sourceOrder - b.sourceOrder)
  const i = sorted.findIndex((c) => c.id === currentId)
  if (i < 0) return { prev: null, next: null }
  return { prev: i > 0 ? sorted[i - 1] : null, next: i < sorted.length - 1 ? sorted[i + 1] : null }
}

// ---- webtoon -------------------------------------------------------------------------

/**
 * The page being read in a vertical strip: the last page whose top is above a line 40% down
 * the viewport; at the very bottom of the strip, the last page.
 */
export function pageAtScroll(tops: number[], scrollTop: number, viewportH: number, totalH: number): number {
  if (!tops.length) return 0
  if (scrollTop + viewportH >= totalH - 2) return tops.length - 1
  const line = scrollTop + viewportH * 0.4
  let page = 0
  for (let i = 0; i < tops.length; i++) {
    if (tops[i] <= line) page = i
    else break
  }
  return page
}

// ---- zoom ------------------------------------------------------------------------------

/** A zoomed view: the page layer is translated by (x, y), then scaled from its top-left. */
export interface View {
  scale: number
  x: number
  y: number
}

export const NO_ZOOM: View = { scale: 1, x: 0, y: 0 }
export const MAX_ZOOM = 4

/** Keeps the scaled layer (the size of the viewport) covering the viewport. */
export function clampView(v: View, vw: number, vh: number, max = MAX_ZOOM): View {
  const scale = Math.max(1, Math.min(max, v.scale))
  const minX = vw * (1 - scale)
  const minY = vh * (1 - scale)
  return {
    scale,
    x: Math.min(0, Math.max(minX, v.x)),
    y: Math.min(0, Math.max(minY, v.y)),
  }
}

/** Zooms by `factor` keeping the screen point (cx, cy) still. */
export function zoomAt(v: View, factor: number, cx: number, cy: number, vw: number, vh: number, max = MAX_ZOOM): View {
  const scale = Math.max(1, Math.min(max, v.scale * factor))
  const k = scale / v.scale
  return clampView({ scale, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }, vw, vh, max)
}

export function isZoomed(v: View): boolean {
  return v.scale > 1.01
}

// ---- debounced progress ----------------------------------------------------------------

export type SendProgress = (chapterId: number, patch: ProgressPatch) => Promise<unknown>

/**
 * Collects page changes and sends the latest one after `delay` ms of quiet, so flipping
 * through ten pages makes one request. Reaching the last page (isRead) is sent at once.
 * `flush()` sends what is pending (leaving the reader, changing chapters).
 */
export class ProgressSaver {
  private timer: ReturnType<typeof setTimeout> | null = null
  private pending: { chapterId: number; patch: ProgressPatch } | null = null
  private sent: { [chapterId: number]: string } = {}
  private readDone: { [chapterId: number]: true } = {}

  constructor(private readonly send: SendProgress, private readonly delay = 1200) {}

  /** A chapter that was read before: re-reading it never marks it unread. */
  knownRead(chapterId: number): void {
    this.readDone[chapterId] = true
  }

  /**
   * What the server already has for a chapter being opened: reporting the same position again
   * sends nothing (opening a chapter must not rewrite its progress or bump its read time).
   */
  known(chapterId: number, stored: ProgressPatch): void {
    if (stored.isRead) this.readDone[chapterId] = true
    this.sent[chapterId] = stored.lastPageRead + ':' + stored.isRead
  }

  /** A report is waiting for its debounce (flush it before the page goes away). */
  hasPending(): boolean {
    return !!this.pending
  }

  report(chapterId: number, page: number, count: number): void {
    if (count <= 0) return
    const patch = progressFor(page, count)
    // Once read, going back a page must not mark the chapter unread again.
    if (this.readDone[chapterId]) patch.isRead = true
    if (this.pending && this.pending.chapterId !== chapterId) this.flush()
    this.pending = { chapterId, patch }
    if (patch.isRead && !this.readDone[chapterId]) {
      this.readDone[chapterId] = true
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
    const key = p.patch.lastPageRead + ':' + p.patch.isRead
    if (this.sent[p.chapterId] === key) return
    this.sent[p.chapterId] = key
    this.send(p.chapterId, p.patch).then(undefined, () => {
      // Forget it so the next report retries.
      delete this.sent[p.chapterId]
    })
  }
}
