// EPUB reader: epub.js, paginated flow. The file is fetched as an ArrayBuffer (the server's file
// URL has no extension, and the offline cache answers the same URL). Font size, theme, margins and
// line height live in a settings sheet and are remembered. Locator = CFI; the percent comes from
// epub.js locations, generated in the background and cached per book.

import { gateInit } from '../api/gate'
import ePub from 'epubjs'
import type { Book as EpubBook, Contents, NavItem, Rendition } from 'epubjs'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Book } from '../api/types'
import { sendBookProgress } from '../offline/sync'
import { actionFor } from '../platform'
import { requestNightToggle } from '../nightlight'
import type { Action } from '../platform'
import { loadEpubPrefs, loadJson, saveEpubPrefs, saveJson } from '../store'
import { swipeStep, tapAction } from '../reader/paging'
import { useApp, useKeys } from '../ui/app'
import { openDetail } from '../ui/nav-target'
import { Button, Choice, Row, Sheet, Spinner, errorText } from '../ui/components'
import { focusFirst } from '../ui/focus'
import { FullscreenChip, useReaderFullscreen } from '../reader/use-fullscreen'
import { BookMenu } from './BookMenu'
import {
  LINE_HEIGHTS, MARGINS, THEMES, THEME_COLORS, epubRules, locationsKey, percentFromLocation, stepFont,
} from './epub-prefs'
import type { EpubPrefs } from './epub-prefs'
import { DebouncedProgress, flushOnHide } from './progress'
import '../reader/reader.css'

const SLIDER_STEPS = 1000
let themeSeq = 0

export default function EpubReader(props: { active: boolean; book: Book }) {
  const { companion, prefs: appPrefs, setPrefs: setAppPrefs, nav, toast } = useApp()
  const book = props.book
  const host = useRef<HTMLDivElement>(null)
  const rendition = useRef<Rendition | null>(null)
  const epub = useRef<EpubBook | null>(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [menu, setMenu] = useState(false)
  const fs = useReaderFullscreen(appPrefs.fullscreen, (v) => setAppPrefs(Object.assign({}, appPrefs, { fullscreen: v })), props.active)
  const fsRef = useRef(fs)
  fsRef.current = fs
  const [sheet, setSheet] = useState<'toc' | 'settings' | null>(null)
  const [toc, setToc] = useState<{ label: string; href: string; depth: number }[]>([])
  const [prefs, setPrefsState] = useState<EpubPrefs>(loadEpubPrefs)
  const [percent, setPercent] = useState(book.progress ? book.progress.percent : 0)
  const [chapter, setChapter] = useState('')
  const locationsReady = useRef(false)
  const lastCfi = useRef('')
  const atEnd = useRef(false)
  const lastTouch = useRef(0)

  const saver = useMemo(() => new DebouncedProgress((p) => sendBookProgress(companion, book.id, p)), [companion, book.id])
  useEffect(() => () => saver.flush(), [saver])
  useEffect(() => flushOnHide(() => saver.flush()), [saver])
  // Another page pushed on top of the reader: save now too.
  useEffect(() => { if (!props.active) saver.flush() }, [props.active, saver])

  const applyPrefs = (p: EpubPrefs) => {
    const r = rendition.current
    if (!r) return
    const name = 'line-' + ++themeSeq
    r.themes.register(name, epubRules(p))
    r.themes.select(name)
    r.themes.fontSize(p.fontSize + '%')
  }
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs

  const setPrefs = (p: EpubPrefs) => {
    setPrefsState(p)
    saveEpubPrefs(p)
    applyPrefs(p)
  }

  const step = (dir: 1 | -1) => {
    const r = rendition.current
    if (!r) return
    if (dir === 1 && atEnd.current) {
      toast('End of the book')
      return
    }
    if (dir === 1) r.next()
    else r.prev()
  }

  const onAction = (a: Action): boolean => {
    if (sheet) return false
    if (a === 'fullscreen') { fsRef.current.toggle(); return true }
    if (menu) {
      if (a === 'back' || a === 'menu') { setMenu(false); return true }
      return false
    }
    switch (a) {
      case 'back': saver.flush(); nav.back(); return true
      case 'enter': case 'menu': setMenu(true); window.setTimeout(focusFirst, 0); return true
      case 'left': case 'up': case 'prev': step(-1); return true
      case 'right': case 'down': case 'next': step(1); return true
      default: return false
    }
  }
  const actionRef = useRef(onAction)
  actionRef.current = onAction
  useKeys((a) => onAction(a), props.active)

  // Open the book.
  useEffect(() => {
    const el = host.current
    if (!el) return
    let live = true
    let r: Rendition | null = null
    fetch(companion.bookFileUrl(book.id), gateInit()).then((res) => {
      if (!res.ok) throw new Error('Could not load the book (HTTP ' + res.status + ')')
      return res.arrayBuffer()
    }).then((buf) => {
      if (!live) return undefined
      const b = ePub(buf)
      epub.current = b
      r = b.renderTo(el, { width: '100%', height: '100%', flow: 'paginated', spread: 'none', allowScriptedContent: false })
      rendition.current = r
      applyPrefs(prefsRef.current)
      r.hooks.content.register((contents: Contents) => wireContents(contents))
      r.on('relocated', (loc: { start: { cfi: string; percentage: number; href: string }; atEnd: boolean }) => onRelocated(b, loc))
      b.loaded.navigation.then((nav) => {
        if (!live) return
        const out: { label: string; href: string; depth: number }[] = []
        const walk = (items: NavItem[], depth: number) => items.forEach((it) => {
          out.push({ label: (it.label || '').trim(), href: it.href, depth })
          if (it.subitems && it.subitems.length) walk(it.subitems, depth + 1)
        })
        walk(nav.toc, 0)
        setToc(out)
      }, () => undefined)
      const start = book.progress && !book.progress.finished && book.progress.locator ? book.progress.locator : undefined
      return r.display(start).catch(() => r && r.display()).then(() => {
        if (live) setReady(true)
        buildLocations(b)
      })
    }).then(undefined, (e) => { if (live) setError(errorText(e)) })
    return () => {
      live = false
      saver.flush()
      try { if (r) r.destroy(); if (epub.current) epub.current.destroy() } catch (e) { /* torn down */ }
      rendition.current = null
      epub.current = null
    }
  }, [book.id])

  const buildLocations = (b: EpubBook) => {
    const cached = loadJson<string>(locationsKey(book.id))
    const done = () => {
      locationsReady.current = true
      if (lastCfi.current) setPercent(b.locations.percentageFromCfi(lastCfi.current))
    }
    if (cached) {
      try { b.locations.load(cached); done(); return } catch (e) { /* regenerate */ }
    }
    b.ready.then(() => b.locations.generate(1024)).then(() => {
      saveJson(locationsKey(book.id), b.locations.save())
      done()
    }).then(undefined, () => undefined)
  }

  const onRelocated = (b: EpubBook, loc: { start: { cfi: string; percentage: number; href: string }; atEnd: boolean }) => {
    const cfi = loc.start.cfi
    lastCfi.current = cfi
    atEnd.current = loc.atEnd
    const pct = locationsReady.current
      ? b.locations.percentageFromCfi(cfi)
      : loc.start.percentage || percentFromLocation(null, 0)
    setPercent(pct)
    setChapter(loc.start.href || '')
    // A finished book reopens at the start but stays finished.
    saver.report({ locator: cfi, percent: loc.atEnd ? 1 : pct, finished: loc.atEnd || !!(book.progress && book.progress.finished) })
  }

  // Taps, swipes and keys inside the book's iframe do not reach the page: wire them here.
  const wireContents = (contents: Contents) => {
    const doc = contents.document
    const frame = contents.window.frameElement as HTMLElement | null
    const hostX = (clientX: number) => clientX + (frame ? frame.getBoundingClientRect().left : 0)
    const hostY = (clientY: number) => clientY + (frame ? frame.getBoundingClientRect().top : 0)
    const tap = (x: number, y: number) => {
      const box = (host.current as HTMLElement).getBoundingClientRect()
      const a = tapAction(x - box.left, y - box.top, box.width, box.height, 'ltr')
      if (a === 'menu') setMenu(true)
      else step(a === 'next' ? 1 : -1)
    }
    let sx = 0
    let sy = 0
    let st = 0
    doc.addEventListener('touchstart', (e: TouchEvent) => {
      lastTouch.current = Date.now()
      sx = e.touches[0].clientX
      sy = e.touches[0].clientY
      st = Date.now()
    }, { passive: true })
    doc.addEventListener('touchend', (e: TouchEvent) => {
      lastTouch.current = Date.now()
      const t = e.changedTouches[0]
      const dx = t.clientX - sx
      const dy = t.clientY - sy
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && Date.now() - st < 500) {
        tap(hostX(t.clientX), hostY(t.clientY))
        e.preventDefault()
        return
      }
      const s = swipeStep(dx, dy, 'ltr')
      if (s) step(s)
    }, { passive: false })
    doc.addEventListener('click', (e: MouseEvent) => {
      if (Date.now() - lastTouch.current < 800) return
      const link = (e.target as HTMLElement).closest ? (e.target as HTMLElement).closest('a') : null
      if (link) return // links turn pages through epub.js
      tap(hostX(e.clientX), hostY(e.clientY))
    })
    doc.addEventListener('keydown', (e: KeyboardEvent) => {
      const a = actionFor(e)
      if (a === 'nightlight') {
        if (!e.repeat) requestNightToggle()
        e.preventDefault()
        return
      }
      if (a && actionRef.current(a)) e.preventDefault()
    })
  }

  // Keep the layout in step with the window.
  useEffect(() => {
    let t = 0
    const onResize = () => {
      window.clearTimeout(t)
      t = window.setTimeout(() => { const h = host.current; if (rendition.current && h) rendition.current.resize(h.clientWidth, h.clientHeight) }, 200)
    }
    window.addEventListener('resize', onResize)
    return () => { window.clearTimeout(t); window.removeEventListener('resize', onResize) }
  }, [])

  const go = (target: string) => {
    const r = rendition.current
    if (r) r.display(target).then(undefined, () => toast('Could not open that part'))
  }

  const seek = (v: number) => {
    const b = epub.current
    if (!b || !locationsReady.current) {
      toast('Still indexing the book…')
      return
    }
    go(b.locations.cfiFromPercentage(v / SLIDER_STEPS))
  }

  const colors = THEME_COLORS[prefs.theme]
  const pctText = Math.round(percent * 100) + '%'
  return (
    <div class="reader-body">
      <div class="epub-host" ref={host} style={{ background: colors.bg }} />
      {!ready && !error ? <Spinner /> : null}
      {error ? (
        <div class="reader-msg">
          <p>{error}</p>
          <Button first onClick={() => nav.back()}>Back</Button>
        </div>
      ) : null}
      {ready && !menu ? <div class="reader-pageno glass-pill">{pctText}</div> : null}
      <FullscreenChip fs={fs} />
      {menu ? (
        <BookMenu
          fs={fs}
          title={book.title}
          subtitle={'EPUB · ' + pctText}
          value={Math.round(percent * SLIDER_STEPS)}
          max={SLIDER_STEPS}
          leftLabel={pctText}
          rightLabel="100%"
          onSeek={seek}
          onClose={() => setMenu(false)}
          onBack={() => { saver.flush(); nav.back() }}
          onDetails={() => { saver.flush(); openDetail(nav, { name: 'bookDetail', id: book.id }) }}
          bottomStart={<Button class="btn-sm" icon="library" first onClick={() => setSheet('toc')}>Contents</Button>}
          actions={<Button class="btn-sm btn-ghost btn-collapse" icon="settings" label="Text settings" onClick={() => setSheet('settings')}>Text</Button>}
        />
      ) : null}
      {sheet === 'toc' ? (
        <Sheet title="Contents" onClose={() => setSheet(null)}>
          {toc.length === 0 ? <p class="hint">This book has no table of contents.</p> : toc.map((t, i) => (
            <Row key={i} first={i === 0} label={<span style={{ paddingLeft: t.depth * 16 + 'px' }}>{t.label || 'Untitled'}</span>}
              current={!!chapter && t.href.split('#')[0] === chapter.split('#')[0]}
              onClick={() => { setSheet(null); setMenu(false); go(t.href) }} />
          ))}
        </Sheet>
      ) : null}
      {sheet === 'settings' ? (
        <Sheet title="Text" onClose={() => setSheet(null)}>
          <Row first label="Larger text" end={<span class="choice">{prefs.fontSize}%</span>} onClick={() => setPrefs(Object.assign({}, prefs, { fontSize: stepFont(prefs.fontSize, 1) }))} />
          <Row label="Smaller text" onClick={() => setPrefs(Object.assign({}, prefs, { fontSize: stepFont(prefs.fontSize, -1) }))} />
          <Choice label="Theme" value={prefs.theme} options={THEMES.map((t) => ({ value: t, label: t.charAt(0).toUpperCase() + t.slice(1) }))}
            onChange={(v) => setPrefs(Object.assign({}, prefs, { theme: v }))} />
          <Choice label="Margins" value={prefs.margin} options={MARGINS.map((m) => ({ value: m, label: m.charAt(0).toUpperCase() + m.slice(1) }))}
            onChange={(v) => setPrefs(Object.assign({}, prefs, { margin: v }))} />
          <Choice label="Line height" value={prefs.lineHeight} options={LINE_HEIGHTS.map((h) => ({ value: h, label: String(h) }))}
            onChange={(v) => setPrefs(Object.assign({}, prefs, { lineHeight: v }))} />
        </Sheet>
      ) : null}
    </div>
  )
}
