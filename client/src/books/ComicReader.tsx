// CBZ / CBR reader: the archive's page images from the server (or the offline cache), in the
// manga reader's modes (paged right-to-left / left-to-right, double page, webtoon strip) with
// the same paging maths (reader/paging.ts), taps, swipes, pinch-zoom and keys.
// Locator = 0-based page index; progress goes through ProgressSaver like the manga reader.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Book } from '../api/types'
import { sendBookProgress } from '../offline/sync'
import { pageImageWidth, isTizen } from '../platform'
import { useStageGestures } from '../reader/gestures'
import {
  MODE_LABEL, NO_ZOOM, READER_MODES, ProgressSaver, buildSlots, buildSpreads, isDouble, isPaged, isRtl, isZoomed, keyStep,
  lastPageOf, pageAtScroll, preloadIndexes, slotOfPage, tapAction,
} from '../reader/paging'
import type { ReaderMode, Slot, View } from '../reader/paging'
import { loadBookMode, saveBookMode } from '../store'
import { useApp, useKeys } from '../ui/app'
import { openDetail } from '../ui/nav-target'
import { Button, Spinner, errorText } from '../ui/components'
import { rlog } from '../ui/transit/src/shell/remote-log'
import { focusFirst } from '../ui/focus'
import { FullscreenChip, useReaderFullscreen } from '../reader/use-fullscreen'
import { BookMenu } from './BookMenu'
import { flushOnHide, pagePercent, resumeIndex } from './progress'
import '../reader/reader.css'

export default function ComicReader(props: { active: boolean; book: Book }) {
  const { companion, prefs, setPrefs, nav, toast } = useApp()
  const book = props.book
  const [mode, setModeState] = useState<ReaderMode>(() => loadBookMode(book.id) || prefs.defaultMode)
  const [count, setCount] = useState(0)
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const [slotIdx, setSlotIdx] = useState(0)
  const [aspects, setAspects] = useState<number[]>([])
  const [menu, setMenu] = useState(false)
  const fs = useReaderFullscreen(prefs.fullscreen, (v) => setPrefs(Object.assign({}, prefs, { fullscreen: v })), props.active)
  const [view, setView] = useState<View>(NO_ZOOM)
  const stage = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const preloaded = useRef<{ [u: string]: HTMLImageElement }>({})
  const countRef = useRef(count)
  countRef.current = count
  const anchor = useRef<number | null>(null)

  const saver = useMemo(() => new ProgressSaver((_id, p) => sendBookProgress(companion, book.id, {
    locator: String(p.lastPageRead), percent: pagePercent(p.lastPageRead, countRef.current), finished: p.isRead,
  })), [companion, book.id])
  useEffect(() => () => saver.flush(), [saver])
  useEffect(() => flushOnHide(() => saver.flush()), [saver])
  // Another page pushed on top of the reader: save now too.
  useEffect(() => { if (!props.active) saver.flush() }, [props.active, saver])

  const url = (i: number) => companion.bookPageUrl(book.id, i, isTizen ? pageImageWidth() : undefined)

  useEffect(() => {
    let live = true
    const start = (n: number) => {
      if (!live) return
      if (n <= 0) { setError('This archive has no readable pages.'); return }
      setCount(n)
      // A finished book opens at the start; looking at it again must not mark it unread.
      if (book.progress && book.progress.finished) saver.knownRead(1)
      setPage(resumeIndex(book.progress, n))
    }
    companion.bookPages(book.id).then((r) => start(r.count), (e) => {
      rlog('book', 'page list of book ' + book.id + ' failed: ' + errorText(e), 'warn')
      // Offline, the page list is not reachable: the archive's page count is enough.
      if (book.pageCount) start(book.pageCount)
      else if (live) setError(errorText(e))
    })
    return () => { live = false }
  }, [book.id])

  const spreads = useMemo(() => buildSpreads(count, isDouble(mode), aspects, prefs.coverAlone), [count, mode, aspects, prefs.coverAlone])
  const slots: Slot[] = useMemo(() => buildSlots(spreads, false).filter((s) => s.kind === 'pages'), [spreads])

  useEffect(() => {
    if (count) setSlotIdx(slotOfPage(slots, page))
  }, [slots, count])

  useEffect(() => {
    if (!count) return
    saver.report(1, page, count)
    const keep: { [u: string]: HTMLImageElement } = {}
    preloadIndexes(page, count, prefs.preload).forEach((i) => {
      const u = url(i)
      keep[u] = preloaded.current[u] || preloadImage(u)
    })
    preloaded.current = keep
  }, [page, count])

  const setMode = (m: ReaderMode) => {
    saveBookMode(book.id, m)
    setModeState(m)
    setView(NO_ZOOM)
    toast(MODE_LABEL[m])
  }

  const goSlot = (i: number) => {
    const s = slots[i]
    if (!s) return
    setSlotIdx(i)
    setView(NO_ZOOM)
    if (stage.current) stage.current.scrollTop = 0
    setPage(lastPageOf(s))
  }

  const scrollStrip = (dir: 1 | -1) => {
    const el = strip.current
    if (!el) return
    anchor.current = null
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 4
    if (dir === 1 && atEnd) { toast('Last page'); return }
    el.scrollTop += dir * el.clientHeight * 0.8
  }

  const step = (dir: 1 | -1) => {
    if (!count) return
    if (!isPaged(mode)) { scrollStrip(dir); return }
    if (dir === 1 && slotIdx >= slots.length - 1) { toast('Last page'); return }
    goSlot(Math.max(0, Math.min(slots.length - 1, slotIdx + dir)))
  }

  const scrollToPage = (p: number) => {
    const el = strip.current
    if (!el) return
    const t = el.querySelectorAll('.strip-page')[p] as HTMLElement | undefined
    el.scrollTop = t && p > 0 ? t.offsetTop : 0
  }

  const onStripScroll = () => {
    const el = strip.current
    if (!el || !count || anchor.current != null) return
    const imgs = el.querySelectorAll('.strip-page')
    const tops: number[] = []
    for (let i = 0; i < imgs.length; i++) tops.push((imgs[i] as HTMLElement).offsetTop)
    const p = pageAtScroll(tops, el.scrollTop, el.clientHeight, el.scrollHeight)
    if (p !== page) setPage(p)
  }

  // Webtoon: jump to the current page once laid out, and follow it while images above load.
  const pageRef = useRef(page)
  pageRef.current = page
  useEffect(() => {
    if (!count || isPaged(mode)) return
    const at = pageRef.current
    anchor.current = at > 0 ? at : null
    scrollToPage(at)
    const t = window.setTimeout(() => { anchor.current = null }, 3000)
    return () => window.clearTimeout(t)
  }, [count, mode])

  const onAspect = (i: number, img: HTMLImageElement) => {
    if (!img.naturalHeight) return
    const a = img.naturalWidth / img.naturalHeight
    setAspects((prev) => {
      if (prev[i] === a) return prev
      const next = prev.slice()
      next[i] = a
      return next
    })
    if (anchor.current != null) {
      const p = anchor.current
      window.requestAnimationFrame(() => scrollToPage(p))
    }
  }

  useKeys((a) => {
    if (a === 'fullscreen') { fs.toggle(); return true }
    if (menu) {
      if (a === 'back' || a === 'menu') { setMenu(false); return true }
      return false
    }
    switch (a) {
      case 'back': saver.flush(); nav.back(); return true
      case 'enter': case 'menu': setMenu(true); window.setTimeout(focusFirst, 0); return true
      case 'left': case 'right': case 'up': case 'down': {
        if (!isPaged(mode) && (a === 'up' || a === 'down')) { scrollStrip(a === 'down' ? 1 : -1); return true }
        const s = keyStep(a, mode)
        if (s) step(s)
        return true
      }
      case 'next': step(1); return true
      case 'prev': step(-1); return true
      default: return false
    }
  }, props.active)

  const fitWidth = prefs.fit === 'width'
  const gestures = useStageGestures({
    el: stage, mode, view, setView, step, menu: () => setMenu(true), zoomable: isPaged(mode) && !fitWidth, deps: [count, mode],
  })

  const cur = slots[slotIdx]
  let body
  if (error) {
    body = (
      <div class="reader-msg">
        <p>{error}</p>
        <Button first onClick={() => nav.back()}>Back</Button>
      </div>
    )
  } else if (!count) {
    body = <Spinner />
  } else if (!isPaged(mode)) {
    const all: number[] = []
    for (let i = 0; i < count; i++) all.push(i)
    body = (
      <div class="strip" ref={strip} onScroll={onStripScroll}
        onTouchStart={() => { anchor.current = null }} onWheel={() => { anchor.current = null }} onClick={(e) => {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
        const a = tapAction(e.clientX - r.left, e.clientY - r.top, r.width, r.height, 'webtoon')
        if (a === 'menu') setMenu(true)
        else scrollStrip(a === 'next' ? 1 : -1)
      }}>
        {all.map((i) => (
          <div class="strip-page" key={i} style={aspects[i] ? undefined : { minHeight: '80vh' }}>
            {i <= page + prefs.preload + 2
              ? <img src={url(i)} alt="" onLoad={(e) => onAspect(i, e.currentTarget as HTMLImageElement)} onError={() => rlog('book', 'page image failed: ' + url(i), 'warn')} />
              : null}
          </div>
        ))}
      </div>
    )
  } else {
    body = (
      <div class={'stage' + (fitWidth ? ' fit-width' : '')} ref={stage} onClick={gestures.onClick} onWheel={gestures.onWheel}>
        {cur && cur.kind === 'pages' ? (
          <div
            class={'spread' + (cur.pages.length > 1 ? ' is-double' : '') + (isRtl(mode) ? ' is-rtl' : '')}
            style={isZoomed(view) ? { transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')' } : undefined}
          >
            {cur.pages.map((i) => (
              <img key={i} class="page-img" src={url(i)} alt="" onLoad={(e) => onAspect(i, e.currentTarget as HTMLImageElement)} onError={() => rlog('book', 'page image failed: ' + url(i), 'warn')} />
            ))}
          </div>
        ) : null}
      </div>
    )
  }

  const shown = cur && cur.kind === 'pages' ? cur.pages.map((p) => p + 1).join('-') : ''
  const rtl = isRtl(mode)
  return (
    <div class="reader-body">
      {body}
      {prefs.pageNumber && count && !menu ? <div class="reader-pageno glass-pill">{isPaged(mode) ? shown || '-' : page + 1} / {count}</div> : null}
      <FullscreenChip fs={fs} />
      {menu ? (
        <BookMenu
          fs={fs}
          title={book.title}
          subtitle={'Page ' + (page + 1) + ' of ' + count}
          value={page}
          max={Math.max(0, count - 1)}
          leftLabel={String(page + 1)}
          rightLabel={String(count)}
          rtl={rtl}
          onSeek={(p) => {
            setPage(p)
            if (isPaged(mode)) setSlotIdx(slotOfPage(slots, p))
            else {
              const el = strip.current
              const t = el && (el.querySelectorAll('.strip-page')[p] as HTMLElement | undefined)
              if (el && t) el.scrollTop = t.offsetTop
            }
          }}
          onClose={() => setMenu(false)}
          onBack={() => { saver.flush(); nav.back() }}
          onDetails={() => { saver.flush(); openDetail(nav, { name: 'bookDetail', id: book.id }) }}
          actions={<Button class="btn-sm btn-ghost btn-collapse" icon="layout" first label={MODE_LABEL[mode]}
            onClick={() => setMode(READER_MODES[(READER_MODES.indexOf(mode) + 1) % READER_MODES.length])}>{MODE_LABEL[mode]}</Button>}
        />
      ) : null}
    </div>
  )
}

function preloadImage(u: string): HTMLImageElement {
  const img = new Image()
  img.src = u
  return img
}
