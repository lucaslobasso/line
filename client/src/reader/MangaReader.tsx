// The manga reader: paged RTL / LTR, double page, and webtoon (vertical strip). Touch: tap
// zones, swipes, pinch-zoom and pan; keys and d-pad: arrows flip (following the reading
// direction), Enter opens the menu, Back leaves. Progress goes to Suwayomi, debounced.
// The arithmetic lives in paging.ts.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { isSourceMissing, loadErrorText } from '../api/restore-extensions'
import type { Chapter, Page } from '../api/types'
import { chapterKey } from '../offline/index-store'
import { offlineIndex, sendChapterProgress } from '../offline/sync'
import { pageImageWidth, setScreenSaver } from '../platform'
import { FullscreenButton, FullscreenChip, useReaderFullscreen } from './use-fullscreen'
import type { ReaderFullscreen } from './use-fullscreen'
import { loadSeriesLook, loadSeriesMode, saveSeriesLook, saveSeriesMode } from '../store'
import { requestExtensionsTab } from '../ui/browse-intent'
import { ScreenFrame, useApp, useKeys } from '../ui/app'
import { openDetail } from '../ui/nav-target'
import { NightButton } from '../ui/nightlight'
import { Button, RangeSlider, Spinner, chapterLabel, errorText } from '../ui/components'
import { focusKey } from '../ui/focus'
import { rlog } from '../ui/transit/src/shell/remote-log'
import {
  MODE_LABEL, NO_ZOOM, ProgressSaver, adjacentChapters, buildSlots, buildSpreads, clampView, isDouble,
  isPaged, isRtl, isZoomed, keyStep, lastPageOf, nearEnd, pageAtScroll, preloadIndexes, resumePage, slotOfPage,
  swipeStep, tapAction, zoomAt,
} from './paging'
import type { ReaderMode, Slot, View } from './paging'
import { effectiveLook, invertTap, resolveBackground, scrollsSideways, dimOpacity } from './reader-prefs'
import type { ReaderLook } from './reader-prefs'
import { ChapterSheet, SettingsSheet } from './ReaderSheets'
import './reader.css'

interface Loaded {
  chapterId: number
  pages: Page[]
  /** Page to show first. */
  start: number
}

export function MangaReader(props: { active: boolean; seriesId: number; chapterId: number; keepPlace?: boolean }) {
  const { manga, prefs, setPrefs, nav, toast } = useApp()
  const [mode, setModeState] = useState<ReaderMode>(() => loadSeriesMode(props.seriesId) || prefs.defaultMode)
  const [chapters, setChapters] = useState<Chapter[] | null>(null)
  const [seriesTitle, setSeriesTitle] = useState('')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const [slotIdx, setSlotIdx] = useState(0)
  const [aspects, setAspects] = useState<number[]>([])
  const [menu, setMenu] = useState(false)
  const [sheet, setSheet] = useState<'settings' | 'chapters' | null>(null)
  const [override, setOverride] = useState<Partial<ReaderLook> | null>(() => loadSeriesLook(props.seriesId))
  const look = effectiveLook(prefs, override)
  const prefersDark = usePrefersDark()
  const [view, setView] = useState<View>(NO_ZOOM)
  const stage = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const pageCache = useRef<{ [chapterId: number]: Promise<Page[]> }>({})
  const preloaded = useRef<{ [url: string]: HTMLImageElement }>({})
  const imgWidth = useMemo(pageImageWidth, [])

  const saver = useMemo(() => new ProgressSaver((id, p) => sendChapterProgress(manga, id, p)), [manga])
  useEffect(() => () => saver.flush(), [saver])
  // A phone / tablet PWA is often backgrounded or killed straight from the reader, before the
  // debounce fires and without unmounting it: send the position as soon as the page is hidden
  // (the request is sent with keepalive, so it survives the page going away).
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') saver.flush() }
    const onPageHide = () => saver.flush()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('beforeunload', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('beforeunload', onPageHide)
    }
  }, [saver])
  // Another page pushed on top of the reader: save now too.
  useEffect(() => { if (!props.active) saver.flush() }, [props.active, saver])

  useEffect(() => {
    setScreenSaver(!look.keepAwake)
    return () => setScreenSaver(true)
  }, [look.keepAwake])
  useWakeLock(look.keepAwake && props.active)
  const fs = useReaderFullscreen(look.fullscreen, (v) => setLook({ fullscreen: v }), props.active)

  const pagesOf = (chapterId: number): Promise<Page[]> => {
    const c = pageCache.current[chapterId]
    if (c) return c
    const p = manga.pages(chapterId).then(undefined, (e) => {
      rlog('reader', 'chapter ' + chapterId + ' pages failed: ' + errorText(e), 'warn')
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

  /**
   * Opens a chapter; `at` = 'resume' | 'start' | 'end'. `keepPlace`: 'resume' opens a finished
   * chapter where it was left (see resumePage).
   */
  const openChapter = (chapterId: number, at: 'resume' | 'start' | 'end', list?: Chapter[], keepPlace?: boolean) => {
    saver.flush()
    setError('')
    setLoaded(null)
    setMenu(false)
    setView(NO_ZOOM)
    setAspects([])
    pagesOf(chapterId).then((pages) => {
      const all = list || chapters || []
      const ch = all.find((c) => c.id === chapterId)
      // What the server has: reopening a chapter where it was left sends nothing (a new chapter
      // still reports page 1 at once, which puts it in History).
      if (ch && (ch.isRead || ch.lastPageRead > 0)) saver.known(chapterId, { lastPageRead: ch.lastPageRead, isRead: ch.isRead })
      const start = at === 'end' ? Math.max(0, pages.length - 1) : at === 'start' || !ch ? 0 : resumePage(ch, pages.length, keepPlace)
      setLoaded({ chapterId, pages, start })
      setPage(start)
    }, (e) => { rlog('reader', 'chapter ' + chapterId + ' did not open: ' + errorText(e), 'error'); setError(loadErrorText(e)) })
  }

  useEffect(() => {
    manga.series(props.seriesId).then((s) => setSeriesTitle(s.title), () => undefined)
    manga.chapters(props.seriesId).then((list) => {
      setChapters(list)
      openChapter(props.chapterId, 'resume', list, props.keepPlace)
    }, (e) => {
      // Offline: the downloaded chapters of this series are the chapter list.
      const saved = offlineIndex.chaptersOf(props.seriesId)
      rlog('reader', 'chapter list of series ' + props.seriesId + ' failed: ' + errorText(e), 'warn')
      if (!saved.length) return setError(loadErrorText(e))
      const first = offlineIndex.get(chapterKey(props.chapterId))
      if (first && first.seriesTitle) setSeriesTitle(first.seriesTitle)
      setChapters(saved)
      openChapter(props.chapterId, 'resume', saved, props.keepPlace)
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
    preloadIndexes(page, count, look.preload).forEach((i) => {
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

  const openMenu = () => {
    setMenu(true)
    window.setTimeout(() => focusKey('reader-slider'), 0)
  }

  useKeys((a) => {
    if (sheet) return false // the sheet takes keys and the d-pad
    if (a === 'fullscreen') {
      fs.toggle()
      return true
    }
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
        openMenu()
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
  const handlers = useRef({ step, openMenu, mode, invert: look.invertTaps, sideways: scrollsSideways(look.fit) })
  handlers.current = { step, openMenu, mode, invert: look.invertTaps, sideways: scrollsSideways(look.fit) }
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
        const action = invertTap(tapAction(t.clientX - r.left, t.clientY - r.top, r.width, r.height, h.mode), h.invert)
        if (action === 'menu') h.openMenu()
        else h.step(action === 'next' ? 1 : -1)
        e.preventDefault()
        return
      }
      // A page that scrolls sideways keeps its swipes for scrolling.
      if (!pan && !(h.sideways && el.scrollWidth > el.clientWidth + 1)) {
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
  }, [loaded, mode, look.fit])

  /** Mouse clicks (desktop, TV pointer): the same tap zones; touch already handled its taps. */
  const onClick = (e: MouseEvent) => {
    if (Date.now() - lastTouch.current < 800) return
    const el = e.currentTarget as HTMLElement
    const r = el.getBoundingClientRect()
    const action = invertTap(tapAction(e.clientX - r.left, e.clientY - r.top, r.width, r.height, mode), look.invertTaps)
    if (action === 'menu') openMenu()
    else step(action === 'next' ? 1 : -1)
  }

  const onWheel = (e: WheelEvent) => {
    if (!isPaged(mode) || look.fit !== 'screen') return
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
  const sideways = scrollsSideways(look.fit)
  // A sideways-scrolling spread (fit height / original) starts at its right edge in RTL.
  useEffect(() => {
    const el = stage.current
    if (el && sideways) el.scrollLeft = isRtl(mode) ? el.scrollWidth : 0
  }, [slotIdx, loaded, look.fit, mode, aspects])
  const bg = resolveBackground(look.background, prefersDark)
  const dim = dimOpacity(look.brightness)

  const toggleBookmark = () => {
    if (!chapter) return
    const id = chapter.id
    const on = !chapter.isBookmarked
    const apply = (v: boolean) => setChapters((cs) => cs && cs.map((c) => (c.id === id ? Object.assign({}, c, { isBookmarked: v }) : c)))
    apply(on)
    manga.updateChapters([id], { isBookmarked: on }).then(
      () => toast(on ? 'Bookmarked' : 'Bookmark removed'),
      (e) => { apply(!on); toast(errorText(e)) },
    )
  }

  /** Changes one look setting: for this series when it has an override, else for every series. */
  const setLook = (patch: Partial<ReaderLook>) => {
    if (override) {
      const next = Object.assign({}, override, patch)
      setOverride(next)
      saveSeriesLook(props.seriesId, next)
    } else {
      setPrefs(Object.assign({}, prefs, patch))
    }
  }
  const setSeriesOnly = (on: boolean) => {
    const next = on ? { fit: look.fit, brightness: look.brightness, background: look.background, invertTaps: look.invertTaps,
      keepAwake: look.keepAwake, pageNumber: look.pageNumber, fullscreen: look.fullscreen, preload: look.preload } : null
    setOverride(next)
    saveSeriesLook(props.seriesId, next)
  }
  let body
  if (error) {
    body = (
      <div class="reader-msg">
        <p>{error}</p>
        {isSourceMissing(error) ? <Button first icon="extension" onClick={() => { requestExtensionsTab(); nav.tab('search') }}>Open Extensions</Button> : null}
        <Button first={!isSourceMissing(error)} onClick={() => openChapter(loaded ? loaded.chapterId : props.chapterId, 'resume')}>Retry</Button>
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
        const action = invertTap(tapAction(e.clientX - r.left, e.clientY - r.top, r.width, r.height, 'webtoon'), look.invertTaps)
        if (action === 'menu') openMenu()
        else scrollStrip(action === 'next' ? 1 : -1)
      }}>
        {adj.prev ? <TransitionCard kind="prev" from={chapter} to={adj.prev} onGo={() => openChapter(adj.prev!.id, 'end')} /> : null}
        {loaded.pages.map((p, i) => (
          <div class="strip-page" key={loaded.chapterId + ':' + i} style={aspects[i] ? undefined : { minHeight: '80vh' }}>
            {i <= page + look.preload + 2
              ? <img src={url(p)} alt="" onLoad={(e) => onAspect(i, e.currentTarget as HTMLImageElement)} onError={() => rlog('reader', 'page image failed: ' + url(p), 'warn')} />
              : null}
          </div>
        ))}
        <TransitionCard kind="next" from={chapter} to={adj.next} onGo={() => adj.next && openChapter(adj.next.id, 'start')} />
      </div>
    )
  } else {
        body = (
      <div class={'stage fit-' + look.fit} ref={stage} onClick={onClick} onWheel={onWheel}>
        {cur && cur.kind === 'pages' ? (
          <div
            class={'spread' + (cur.pages.length > 1 ? ' is-double' : '') + (isRtl(mode) && !sideways ? ' is-rtl' : '')}
            style={isZoomed(view) ? { transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')' } : undefined}
          >
            {(isRtl(mode) && sideways ? cur.pages.slice().reverse() : cur.pages).map((i) => (
              <img key={loaded.chapterId + ':' + i} class="page-img" src={url(loaded.pages[i])} alt=""
                onLoad={(e) => onAspect(i, e.currentTarget as HTMLImageElement)}
                onError={() => rlog('reader', 'page image failed: ' + url(loaded.pages[i]), 'warn')} />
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
    <ScreenFrame active={props.active} class={'reader mode-' + mode + ' bg-' + bg}>
      {body}
      {dim > 0 ? <div class="reader-dim" style={{ opacity: dim }} /> : null}
      {look.pageNumber && loaded && count && !menu ? (
        <div class="reader-pageno glass-pill">{isPaged(mode) ? shownPage || '–' : page + 1} / {count}</div>
      ) : null}
      {menu ? (
        <ReaderMenu
          fs={fs}
          title={seriesTitle}
          chapter={chapter}
          mode={mode}
          page={page}
          count={count}
          bookmarked={!!(chapter && chapter.isBookmarked)}
          onBookmark={toggleBookmark}
          onChapters={() => { setMenu(false); setSheet('chapters') }}
          onSettings={() => { setMenu(false); setSheet('settings') }}
          hasPrev={!!adj.prev}
          hasNext={!!adj.next}
          onClose={() => setMenu(false)}
          onBack={() => { saver.flush(); nav.back() }}
          onDetails={() => { saver.flush(); openDetail(nav, { name: 'series', id: props.seriesId }) }}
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
      <FullscreenChip fs={fs} />
      {sheet === 'settings' ? (
        <SettingsSheet title={seriesTitle} mode={mode} look={look} seriesOnly={!!override} coverAlone={prefs.coverAlone}
          onMode={setMode} onLook={setLook} onSeriesOnly={setSeriesOnly}
          onCoverAlone={(v) => setPrefs(Object.assign({}, prefs, { coverAlone: v }))}
          onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'chapters' ? (
        <ChapterSheet chapters={chapters || []} currentId={loaded ? loaded.chapterId : props.chapterId}
          onJump={(id) => { setSheet(null); if (!loaded || id !== loaded.chapterId) openChapter(id, 'resume') }}
          onClose={() => setSheet(null)} />
      ) : null}
    </ScreenFrame>
  )
}

/** Device theme for the "auto" background; null where matchMedia is missing. */
function usePrefersDark(): boolean | null {
  const get = () => {
    try { return window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)').matches : null } catch (e) { return null }
  }
  const [dark, setDark] = useState<boolean | null>(get)
  useEffect(() => {
    let mq: MediaQueryList | null = null
    try { mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null } catch (e) { mq = null }
    if (!mq || !mq.addListener) return
    const h = () => setDark(get())
    mq.addListener(h)
    return () => mq!.removeListener(h)
  }, [])
  return dark
}

/** Screen Wake Lock where the browser has it (no-op on Chromium 63 / Tizen, which use the screen saver call). */
function useWakeLock(on: boolean): void {
  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }
    if (!on || !nav.wakeLock) return
    let lock: { release(): Promise<void> } | null = null
    let dead = false
    const acquire = () => {
      if (dead || lock || document.visibilityState !== 'visible') return
      nav.wakeLock!.request('screen').then((l) => {
        if (dead) { l.release().then(undefined, () => undefined); return }
        lock = l
      }, () => undefined)
    }
    const onVis = () => { lock = null; acquire() }
    document.addEventListener('visibilitychange', onVis)
    acquire()
    return () => {
      dead = true
      document.removeEventListener('visibilitychange', onVis)
      if (lock) lock.release().then(undefined, () => undefined)
    }
  }, [on])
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
  fs: ReaderFullscreen
  title: string
  chapter: Chapter | null
  mode: ReaderMode
  page: number
  count: number
  hasPrev: boolean
  hasNext: boolean
  bookmarked: boolean
  onClose: () => void
  onBack: () => void
  onDetails: () => void
  onSeek: (p: number) => void
  onBookmark: () => void
  onChapters: () => void
  onSettings: () => void
  onPrevChapter: () => void
  onNextChapter: () => void
}) {
  const rtl = isRtl(props.mode)
  // In RTL the slider runs right to left, like the pages. The slider takes focus first (the reader
  // focuses it when the menu opens); Up goes to the top bar, Left / Right step pages.
  return (
    <div class="reader-menu" onClick={props.onClose}>
      <div class="reader-top glass-bar glass-bar-top" onClick={(e) => e.stopPropagation()}>
        <Button class="btn-icon btn-ghost" icon="chevron-left" label="Back" onClick={props.onBack} />
        <button type="button" class="reader-titles reader-titles-btn" data-f="" tabIndex={-1} title="Series details" onClick={props.onDetails}>
          <div class="reader-title">{props.title}</div>
          <div class="reader-sub">{props.chapter ? chapterLabel(props.chapter) : ''}</div>
        </button>
        <Button class="btn-icon btn-ghost" icon="chapters" label="Chapters" onClick={props.onChapters} />
        <Button class={'btn-icon btn-ghost' + (props.bookmarked ? ' is-on' : '')} icon={props.bookmarked ? 'bookmark-filled' : 'bookmark'}
          label={props.bookmarked ? 'Remove bookmark' : 'Bookmark chapter'} onClick={props.onBookmark} />
        <NightButton />
        {props.fs.supported ? <FullscreenButton fs={props.fs} /> : null}
        <Button class="btn-icon btn-ghost" icon="settings" label="Reader settings" onClick={props.onSettings} />
      </div>
      <div class="reader-bottom glass-bar" onClick={(e) => e.stopPropagation()}>
        <Button class="btn-icon" icon="chevron-left" label={rtl ? 'Next chapter' : 'Previous chapter'}
          disabled={rtl ? !props.hasNext : !props.hasPrev} onClick={rtl ? props.onNextChapter : props.onPrevChapter} />
        <div class="reader-slider">
          <span class="reader-slider-label tnum">{rtl ? props.count : props.page + 1}</span>
          <RangeSlider label="Page" fk="reader-slider" value={props.page} max={props.count - 1} rtl={rtl} onSeek={props.onSeek} />
          <span class="reader-slider-label tnum">{rtl ? props.page + 1 : props.count}</span>
        </div>
        <Button class="btn-icon" icon="chevron-right" label={rtl ? 'Previous chapter' : 'Next chapter'}
          disabled={rtl ? !props.hasPrev : !props.hasNext} onClick={rtl ? props.onPrevChapter : props.onNextChapter} />
      </div>
    </div>
  )
}
