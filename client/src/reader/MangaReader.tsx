// The manga reader: paged RTL / LTR, double page, and webtoon (vertical strip). Touch: tap
// zones, swipes, pinch-zoom and pan; keys and d-pad: arrows flip (following the reading
// direction), Enter opens the menu, Back leaves. Progress goes to Suwayomi, debounced.
// The arithmetic lives in paging.ts.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Chapter, Page } from '../api/types'
import { chapterKey } from '../offline/index-store'
import { offlineIndex, sendChapterProgress } from '../offline/sync'
import { pageImageWidth, setScreenSaver } from '../platform'
import { loadSeriesMode, saveSeriesMode } from '../store'
import { ScreenFrame, useApp, useKeys } from '../ui/app'
import { Button, Spinner, chapterLabel, errorText } from '../ui/components'
import { focusFirst } from '../ui/focus'
import {
  MODE_LABEL, NO_ZOOM, READER_MODES, ProgressSaver, adjacentChapters, buildSlots, buildSpreads, clampView, isDouble,
  isPaged, isRtl, isZoomed, keyStep, lastPageOf, nearEnd, pageAtScroll, preloadIndexes, resumePage, slotOfPage,
  swipeStep, tapAction, zoomAt,
} from './paging'
import type { ReaderMode, Slot, View } from './paging'
import './reader.css'

interface Loaded {
  chapterId: number
  pages: Page[]
  /** Page to show first. */
  start: number
}

export function MangaReader(props: { active: boolean; seriesId: number; chapterId: number }) {
  const { manga, prefs, nav, toast } = useApp()
  const [mode, setModeState] = useState<ReaderMode>(() => loadSeriesMode(props.seriesId) || prefs.defaultMode)
  const [chapters, setChapters] = useState<Chapter[] | null>(null)
  const [seriesTitle, setSeriesTitle] = useState('')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const [slotIdx, setSlotIdx] = useState(0)
  const [aspects, setAspects] = useState<number[]>([])
  const [menu, setMenu] = useState(false)
  const [view, setView] = useState<View>(NO_ZOOM)
  const stage = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const pageCache = useRef<{ [chapterId: number]: Promise<Page[]> }>({})
  const preloaded = useRef<{ [url: string]: HTMLImageElement }>({})
  const imgWidth = useMemo(pageImageWidth, [])

  const saver = useMemo(() => new ProgressSaver((id, p) => sendChapterProgress(manga, id, p)), [manga])
  useEffect(() => () => saver.flush(), [saver])

  useEffect(() => {
    setScreenSaver(false)
    return () => setScreenSaver(true)
  }, [])

  const pagesOf = (chapterId: number): Promise<Page[]> => {
    const c = pageCache.current[chapterId]
    if (c) return c
    const p = manga.pages(chapterId).then(undefined, (e) => {
      // Offline: a downloaded chapter carries its own page list.
      const saved = offlineIndex.get(chapterKey(chapterId))
      if (saved && saved.pages) return saved.pages
      throw e
    })
    pageCache.current[chapterId] = p
    p.then(undefined, () => { delete pageCache.current[chapterId] })
    return p
  }

  const chapter = chapters && loaded ? chapters.find((c) => c.id === loaded.chapterId) || null : null
  const adj = chapters && loaded ? adjacentChapters(chapters, loaded.chapterId) : { prev: null, next: null }

  /** Opens a chapter; `at` = 'resume' | 'start' | 'end'. */
  const openChapter = (chapterId: number, at: 'resume' | 'start' | 'end', list?: Chapter[]) => {
    saver.flush()
    setError('')
    setLoaded(null)
    setMenu(false)
    setView(NO_ZOOM)
    setAspects([])
    pagesOf(chapterId).then((pages) => {
      const all = list || chapters || []
      const ch = all.find((c) => c.id === chapterId)
      if (ch && ch.isRead) saver.knownRead(chapterId)
      const start = at === 'end' ? Math.max(0, pages.length - 1) : at === 'start' || !ch ? 0 : resumePage(ch, pages.length)
      setLoaded({ chapterId, pages, start })
      setPage(start)
    }, (e) => setError(errorText(e)))
  }

  useEffect(() => {
    manga.series(props.seriesId).then((s) => setSeriesTitle(s.title), () => undefined)
    manga.chapters(props.seriesId).then((list) => {
      setChapters(list)
      openChapter(props.chapterId, 'resume', list)
    }, (e) => {
      // Offline: the downloaded chapters of this series are the chapter list.
      const saved = offlineIndex.chaptersOf(props.seriesId)
      if (!saved.length) return setError(errorText(e))
      const first = offlineIndex.get(chapterKey(props.chapterId))
      if (first && first.seriesTitle) setSeriesTitle(first.seriesTitle)
      setChapters(saved)
      openChapter(props.chapterId, 'resume', saved)
    })
  }, [manga, props.seriesId, props.chapterId])

  const count = loaded ? loaded.pages.length : 0
  const spreads = useMemo(() => buildSpreads(count, isDouble(mode), aspects, prefs.coverAlone), [count, mode, aspects, prefs.coverAlone])
  const slots: Slot[] = useMemo(() => buildSlots(spreads, !!adj.prev), [spreads, !!adj.prev])

  // Keep the slot on the current page when spreads change (mode switch, aspects known).
  useEffect(() => {
    if (!loaded) return
    setSlotIdx(slotOfPage(slots, page))
  }, [slots, loaded])

  const url = (p: Page) => manga.imageUrl(p.path, imgWidth)

  // Progress + preloading whenever the visible page changes.
  useEffect(() => {
    if (!loaded || !count) return
    saver.report(loaded.chapterId, page, count)
    const keep: { [u: string]: HTMLImageElement } = {}
    preloadIndexes(page, count, prefs.preload).forEach((i) => {
      const u = url(loaded.pages[i])
      keep[u] = preloaded.current[u] || preloadImage(u)
    })
    if (nearEnd(page, count) && adj.next) {
      const nextId = adj.next.id
      pagesOf(nextId).then((ps) => ps.slice(0, 2).forEach((p) => {
        const u = url(p)
        if (!preloaded.current[u]) preloaded.current[u] = preloadImage(u)
      }), () => undefined)
    }
    preloaded.current = Object.assign(keep, pickNextChapter(preloaded.current, keep))
  }, [page, loaded])

  const setMode = (m: ReaderMode) => {
    saveSeriesMode(props.seriesId, m)
    setModeState(m)
    setView(NO_ZOOM)
    toast(MODE_LABEL[m])
  }

  // ---- paged navigation --------------------------------------------------------------

  const goSlot = (i: number) => {
    const s = slots[i]
    if (!s) return
    setSlotIdx(i)
    setView(NO_ZOOM)
    if (stage.current) stage.current.scrollTop = 0
    if (s.kind === 'pages') setPage(lastPageOf(s))
  }

  const step = (dir: 1 | -1) => {
    if (!loaded) return
    if (!isPaged(mode)) {
      scrollStrip(dir)
      return
    }
    const cur = slots[slotIdx]
    if (cur && cur.kind === 'next' && dir === 1) {
      if (adj.next) openChapter(adj.next.id, 'start')
      else toast('No next chapter')
      return
    }
    if (cur && cur.kind === 'prev' && dir === -1) {
      if (adj.prev) openChapter(adj.prev.id, 'end')
      return
    }
    goSlot(Math.max(0, Math.min(slots.length - 1, slotIdx + dir)))
  }

  // ---- webtoon -----------------------------------------------------------------------

  const scrollStrip = (dir: 1 | -1) => {
    const el = strip.current
    if (!el) return
    anchor.current = null
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 4
    if (dir === 1 && atEnd) {
      if (adj.next) openChapter(adj.next.id, 'start')
      else toast('No next chapter')
      return
    }
    if (dir === -1 && el.scrollTop <= 0 && adj.prev) {
      openChapter(adj.prev.id, 'end')
      return
    }
    el.scrollTop += dir * el.clientHeight * 0.8
  }

  /** While set, the strip is held on this page (see the jump effect below). */
  const anchor = useRef<number | null>(null)

  const scrollToPage = (p: number) => {
    const el = strip.current
    if (!el) return
    const target = el.querySelectorAll('.strip-page')[p] as HTMLElement | undefined
    el.scrollTop = target && p > 0 ? target.offsetTop : 0
  }

  const onStripScroll = () => {
    const el = strip.current
    if (!el || !loaded || anchor.current != null) return
    const imgs = el.querySelectorAll('.strip-page')
    const tops: number[] = []
    for (let i = 0; i < imgs.length; i++) tops.push((imgs[i] as HTMLElement).offsetTop)
    const p = pageAtScroll(tops, el.scrollTop, el.clientHeight, el.scrollHeight)
    if (p !== page) setPage(p)
  }

  // Webtoon: jump to the current page once the strip is laid out (chapter opened, mode changed).
  const pageRef = useRef(page)
  pageRef.current = page
  useEffect(() => {
    if (!loaded || isPaged(mode)) return
    const el = strip.current
    if (!el) return
    const at = pageRef.current
    anchor.current = at > 0 ? at : null
    scrollToPage(at)
    // Images above the target load and push it down; follow it until they settle.
    const t = window.setTimeout(() => { anchor.current = null }, 3000)
    return () => window.clearTimeout(t)
  }, [loaded, mode])

  // ---- keys --------------------------------------------------------------------------

  useKeys((a) => {
    if (menu) {
      if (a === 'back' || a === 'menu') {
        setMenu(false)
        return true
      }
      return false // the menu's buttons take the d-pad
    }
    switch (a) {
      case 'back':
        saver.flush()
        nav.back()
        return true
      case 'enter':
      case 'menu':
        setMenu(true)
        window.setTimeout(focusFirst, 0)
        return true
      case 'left': case 'right': case 'up': case 'down': {
        if (!isPaged(mode) && (a === 'up' || a === 'down')) {
          scrollStrip(a === 'down' ? 1 : -1)
          return true
        }
        const s = keyStep(a, mode)
        if (s) step(s)
        return true
      }
      case 'next': step(1); return true
      case 'prev': step(-1); return true
      default: return false
    }
  }, props.active)

  // ---- touch (paged): taps, swipes, pinch and pan -------------------------------------

  const viewRef = useRef(view)
  viewRef.current = view
  const handlers = useRef({ step, setMenu, mode })
  handlers.current = { step, setMenu, mode }
  const lastTouch = useRef(0)

  useEffect(() => {
    const el = stage.current
    if (!el) return
    let startX = 0
    let startY = 0
    let startT = 0
    let moved = false
    let pinch: { d: number; v: View } | null = null
    let pan: { x: number; y: number; v: View } | null = null

    const dist = (t: TouchList) => Math.sqrt(Math.pow(t[0].clientX - t[1].clientX, 2) + Math.pow(t[0].clientY - t[1].clientY, 2))

    const onStart = (e: TouchEvent) => {
      lastTouch.current = Date.now()
      if (e.touches.length === 2) {
        pinch = { d: dist(e.touches), v: viewRef.current }
        pan = null
        moved = true
        return
      }
      const t = e.touches[0]
      startX = t.clientX
      startY = t.clientY
      startT = Date.now()
      moved = false
      pan = isZoomed(viewRef.current) ? { x: t.clientX, y: t.clientY, v: viewRef.current } : null
    }
    const onMove = (e: TouchEvent) => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (pinch && e.touches.length === 2) {
        e.preventDefault()
        const r = el.getBoundingClientRect()
        const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left
        const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top
        setView(zoomAt(pinch.v, dist(e.touches) / pinch.d, cx, cy, w, h))
        return
      }
      const t = e.touches[0]
      if (Math.abs(t.clientX - startX) > 10 || Math.abs(t.clientY - startY) > 10) moved = true
      if (pan) {
        e.preventDefault()
        setView(clampView({ scale: pan.v.scale, x: pan.v.x + t.clientX - pan.x, y: pan.v.y + t.clientY - pan.y }, w, h))
      }
    }
    const onEnd = (e: TouchEvent) => {
      lastTouch.current = Date.now()
      if (pinch) {
        if (e.touches.length < 2) pinch = null
        return
      }
      const t = e.changedTouches[0]
      const h = handlers.current
      if (!moved && Date.now() - startT < 500) {
        const r = el.getBoundingClientRect()
        const action = tapAction(t.clientX - r.left, t.clientY - r.top, r.width, r.height, h.mode)
        if (action === 'menu') h.setMenu(true)
        else h.step(action === 'next' ? 1 : -1)
        e.preventDefault()
        return
      }
      if (!pan) {
        const s = swipeStep(t.clientX - startX, t.clientY - startY, h.mode)
        if (s) h.step(s)
      }
      pan = null
    }
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd, { passive: false })
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
    }
  }, [loaded, mode])

  /** Mouse clicks (desktop, TV pointer): the same tap zones; touch already handled its taps. */
  const onClick = (e: MouseEvent) => {
    if (Date.now() - lastTouch.current < 800) return
    const el = e.currentTarget as HTMLElement
    const r = el.getBoundingClientRect()
    const action = tapAction(e.clientX - r.left, e.clientY - r.top, r.width, r.height, mode)
    if (action === 'menu') setMenu(true)
    else step(action === 'next' ? 1 : -1)
  }

  const onWheel = (e: WheelEvent) => {
    if (!isPaged(mode) || prefs.fit === 'width') return
    if (e.ctrlKey) {
      e.preventDefault()
      const el = e.currentTarget as HTMLElement
      const r = el.getBoundingClientRect()
      setView(zoomAt(view, e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top, r.width, r.height))
    }
  }

  // ---- render ------------------------------------------------------------------------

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

  const cur = slots[slotIdx]
  let body
  if (error) {
    body = (
      <div class="reader-msg">
        <p>{error}</p>
        <Button first onClick={() => openChapter(loaded ? loaded.chapterId : props.chapterId, 'resume')}>Retry</Button>
        <Button onClick={() => nav.back()}>Back</Button>
      </div>
    )
  } else if (!loaded) {
    body = <Spinner />
  } else if (!isPaged(mode)) {
    body = (
      <div class="strip" ref={strip} onScroll={onStripScroll}
        onTouchStart={() => { anchor.current = null }} onWheel={() => { anchor.current = null }} onClick={(e) => {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
        const action = tapAction(e.clientX - r.left, e.clientY - r.top, r.width, r.height, 'webtoon')
        if (action === 'menu') setMenu(true)
        else scrollStrip(action === 'next' ? 1 : -1)
      }}>
        {adj.prev ? <TransitionCard kind="prev" from={chapter} to={adj.prev} onGo={() => openChapter(adj.prev!.id, 'end')} /> : null}
        {loaded.pages.map((p, i) => (
          <div class="strip-page" key={loaded.chapterId + ':' + i} style={aspects[i] ? undefined : { minHeight: '80vh' }}>
            {i <= page + prefs.preload + 2
              ? <img src={url(p)} alt="" onLoad={(e) => onAspect(i, e.currentTarget as HTMLImageElement)} />
              : null}
          </div>
        ))}
        <TransitionCard kind="next" from={chapter} to={adj.next} onGo={() => adj.next && openChapter(adj.next.id, 'start')} />
      </div>
    )
  } else {
    const fitWidth = prefs.fit === 'width'
    body = (
      <div class={'stage' + (fitWidth ? ' fit-width' : '')} ref={stage} onClick={onClick} onWheel={onWheel}>
        {cur && cur.kind === 'pages' ? (
          <div
            class={'spread' + (cur.pages.length > 1 ? ' is-double' : '') + (isRtl(mode) ? ' is-rtl' : '')}
            style={isZoomed(view) ? { transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')' } : undefined}
          >
            {cur.pages.map((i) => (
              <img key={loaded.chapterId + ':' + i} class="page-img" src={url(loaded.pages[i])} alt=""
                onLoad={(e) => onAspect(i, e.currentTarget as HTMLImageElement)} />
            ))}
          </div>
        ) : cur ? (
          <TransitionCard kind={cur.kind} from={chapter} to={cur.kind === 'next' ? adj.next : adj.prev}
            onGo={() => step(cur.kind === 'next' ? 1 : -1)} />
        ) : null}
      </div>
    )
  }

  const shownPage = cur && cur.kind === 'pages' ? cur.pages.map((p) => p + 1).join('-') : ''
  return (
    <ScreenFrame active={props.active} class={'reader mode-' + mode}>
      {body}
      {prefs.pageNumber && loaded && count && !menu ? (
        <div class="reader-pageno">{isPaged(mode) ? shownPage || '–' : page + 1} / {count}</div>
      ) : null}
      {menu ? (
        <ReaderMenu
          title={seriesTitle}
          chapter={chapter}
          mode={mode}
          page={page}
          count={count}
          hasPrev={!!adj.prev}
          hasNext={!!adj.next}
          onClose={() => setMenu(false)}
          onBack={() => { saver.flush(); nav.back() }}
          onMode={() => setMode(READER_MODES[(READER_MODES.indexOf(mode) + 1) % READER_MODES.length])}
          onSeek={(p) => {
            setPage(p)
            if (isPaged(mode)) setSlotIdx(slotOfPage(slots, p))
            else {
              const el = strip.current
              const t = el && (el.querySelectorAll('.strip-page')[p] as HTMLElement | undefined)
              if (el && t) el.scrollTop = t.offsetTop
            }
          }}
          onPrevChapter={() => adj.prev && openChapter(adj.prev.id, 'start')}
          onNextChapter={() => adj.next && openChapter(adj.next.id, 'start')}
        />
      ) : null}
    </ScreenFrame>
  )
}

function preloadImage(u: string): HTMLImageElement {
  const img = new Image()
  img.src = u
  return img
}

/** Keeps preloaded next-chapter images that are not in `keep` (they were requested separately). */
function pickNextChapter(all: { [u: string]: HTMLImageElement }, keep: { [u: string]: HTMLImageElement }): { [u: string]: HTMLImageElement } {
  const out: { [u: string]: HTMLImageElement } = {}
  let n = 0
  for (const k in all) {
    if (!keep[k] && n < 4) {
      out[k] = all[k]
      n++
    }
  }
  return out
}

function TransitionCard(props: { kind: 'prev' | 'next'; from: Chapter | null; to: Chapter | null; onGo: () => void }) {
  const { kind, from, to } = props
  return (
    <div class="transition">
      <div class="transition-box">
        {kind === 'next' ? (
          <div>
            <p class="transition-label">Finished</p>
            <p class="transition-name">{from ? chapterLabel(from) : ''}</p>
            <p class="transition-label">{to ? 'Next' : 'There is no next chapter'}</p>
            {to ? <p class="transition-name">{chapterLabel(to)}</p> : null}
          </div>
        ) : (
          <div>
            <p class="transition-label">Current</p>
            <p class="transition-name">{from ? chapterLabel(from) : ''}</p>
            <p class="transition-label">Previous</p>
            <p class="transition-name">{to ? chapterLabel(to) : ''}</p>
          </div>
        )}
        {to ? (
          <Button primary onClick={props.onGo}>{kind === 'next' ? 'Next chapter' : 'Previous chapter'}</Button>
        ) : null}
      </div>
    </div>
  )
}

function ReaderMenu(props: {
  title: string
  chapter: Chapter | null
  mode: ReaderMode
  page: number
  count: number
  hasPrev: boolean
  hasNext: boolean
  onClose: () => void
  onBack: () => void
  onMode: () => void
  onSeek: (p: number) => void
  onPrevChapter: () => void
  onNextChapter: () => void
}) {
  const rtl = isRtl(props.mode)
  // In RTL the slider runs right to left, like the pages.
  return (
    <div class="reader-menu" onClick={props.onClose}>
      <div class="reader-top" onClick={(e) => e.stopPropagation()}>
        <Button class="btn-icon btn-ghost" icon="back" label="Back" onClick={props.onBack} />
        <div class="reader-titles">
          <div class="reader-title">{props.title}</div>
          <div class="reader-sub">{props.chapter ? chapterLabel(props.chapter) : ''}</div>
        </div>
        <Button class="btn-sm btn-ghost" icon="layout" first onClick={props.onMode}>{MODE_LABEL[props.mode]}</Button>
      </div>
      <div class="reader-bottom" onClick={(e) => e.stopPropagation()}>
        <Button class="btn-icon" icon="back" label={rtl ? 'Next chapter' : 'Previous chapter'}
          disabled={rtl ? !props.hasNext : !props.hasPrev} onClick={rtl ? props.onNextChapter : props.onPrevChapter} />
        <div class="reader-slider">
          <span>{props.page + 1}</span>
          <input
            type="range"
            min={0}
            max={Math.max(0, props.count - 1)}
            value={props.page}
            tabIndex={-1}
            dir={rtl ? 'rtl' : 'ltr'}
            onInput={(e) => props.onSeek(Number((e.currentTarget as HTMLInputElement).value))}
          />
          <span>{props.count}</span>
        </div>
        <Button class="btn-icon" icon="next" label={rtl ? 'Previous chapter' : 'Next chapter'}
          disabled={rtl ? !props.hasPrev : !props.hasNext} onClick={rtl ? props.onPrevChapter : props.onNextChapter} />
      </div>
    </div>
  )
}
