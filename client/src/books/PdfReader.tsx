// PDF reader: pdf.js (legacy build), streamed with HTTP Range from the server (or answered from
// the offline cache). One page at a time, fit page or fit width, pinch / ctrl+wheel zoom, tap
// zones, swipes, arrows and the d-pad. Progress = 0-based page index, saved with the manga
// reader's ProgressSaver; the first page becomes the cover when the book has none.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Book } from '../api/types'
import { sendBookProgress } from '../offline/sync'
import { useStageGestures } from '../reader/gestures'
import { NO_ZOOM, ProgressSaver, isZoomed, keyStep } from '../reader/paging'
import type { View } from '../reader/paging'
import { loadPdfFit, savePdfFit } from '../store'
import { useApp, useKeys } from '../ui/app'
import { openDetail } from '../ui/nav-target'
import { Button, Spinner, errorText } from '../ui/components'
import { focusFirst } from '../ui/focus'
import { FullscreenChip, useReaderFullscreen } from '../reader/use-fullscreen'
import { BookMenu } from './BookMenu'
import { flushOnHide, pagePercent, resumeIndex } from './progress'
import { pdfjs } from './pdfjs'
import type { PdfDocument } from './pdfjs'
import '../reader/reader.css'

const MAX_SIDE = 4096

export default function PdfReader(props: { active: boolean; book: Book }) {
  const { companion, prefs, setPrefs, nav, toast } = useApp()
  const book = props.book
  const [doc, setDoc] = useState<PdfDocument | null>(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const [fit, setFit] = useState(loadPdfFit)
  const [view, setView] = useState<View>(NO_ZOOM)
  const [menu, setMenu] = useState(false)
  const fs = useReaderFullscreen(prefs.fullscreen, (v) => setPrefs(Object.assign({}, prefs, { fullscreen: v })), props.active)
  const [busy, setBusy] = useState(true)
  const [size, setSize] = useState(0)
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const count = doc ? doc.numPages : 0
  const countRef = useRef(count)
  countRef.current = count

  const saver = useMemo(() => new ProgressSaver((_id, p) => sendBookProgress(companion, book.id, {
    locator: String(p.lastPageRead), percent: pagePercent(p.lastPageRead, countRef.current), finished: p.isRead,
  })), [companion, book.id])
  useEffect(() => () => saver.flush(), [saver])
  useEffect(() => flushOnHide(() => saver.flush()), [saver])
  // Another page pushed on top of the reader: save now too.
  useEffect(() => { if (!props.active) saver.flush() }, [props.active, saver])

  // Load the document (the URL is the server's file endpoint; pdf.js asks for byte ranges).
  useEffect(() => {
    let live = true
    const task = pdfjs.getDocument({ url: companion.bookFileUrl(book.id), rangeChunkSize: 131072 })
    task.promise.then((d) => {
      if (!live) return
      setDoc(d)
      // A finished book opens at the start; looking at it again must not mark it unread.
      if (book.progress && book.progress.finished) saver.knownRead(1)
      setPage(resumeIndex(book.progress, d.numPages))
      if (!book.hasCover) uploadCover(d)
    }, (e) => { if (live) setError(errorText(e)) })
    return () => {
      live = false
      task.destroy().then(undefined, () => undefined)
    }
  }, [book.id])

  // Render page 1 small once and hand it to the server as the book's cover.
  const uploadCover = (d: PdfDocument) => {
    d.getPage(1).then((p) => {
      const v1 = p.getViewport({ scale: 1 })
      const vp = p.getViewport({ scale: 360 / v1.width })
      const c = document.createElement('canvas')
      c.width = Math.round(vp.width)
      c.height = Math.round(vp.height)
      const ctx = c.getContext('2d')
      if (!ctx) return undefined
      return p.render({ canvasContext: ctx, canvas: c, viewport: vp }).promise.then(() => new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.82)))
    }).then((blob) => (blob ? companion.putCover(book.id, blob) : undefined)).then(undefined, () => undefined)
  }

  // Re-render when the page, fit or window size changes.
  useEffect(() => {
    const cv = canvas.current
    const st = stage.current
    if (!doc || !cv || !st) return
    let live = true
    let task: { cancel(): void; promise: Promise<unknown> } | null = null
    setBusy(true)
    doc.getPage(page + 1).then((p) => {
      if (!live) return undefined
      const v1 = p.getViewport({ scale: 1 })
      const w = st.clientWidth || 1
      const h = st.clientHeight || 1
      const fitScale = fit === 'width' ? w / v1.width : Math.min(w / v1.width, h / v1.height)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      let scale = fitScale * dpr * 1.5
      const longest = Math.max(v1.width, v1.height) * scale
      if (longest > MAX_SIDE) scale *= MAX_SIDE / longest
      const vp = p.getViewport({ scale })
      // Draw offscreen and swap, so flipping never shows a blank page.
      const off = document.createElement('canvas')
      off.width = Math.round(vp.width)
      off.height = Math.round(vp.height)
      const ctx = off.getContext('2d')
      if (!ctx) return undefined
      task = p.render({ canvasContext: ctx, canvas: off, viewport: vp })
      return task.promise.then(() => {
        if (!live) return
        cv.width = off.width
        cv.height = off.height
        const out = cv.getContext('2d')
        if (out) out.drawImage(off, 0, 0)
        setBusy(false)
      })
    }).then(undefined, (e) => {
      if (live && !(e && e.name === 'RenderingCancelledException')) setError(errorText(e))
    })
    return () => {
      live = false
      if (task) task.cancel()
    }
  }, [doc, page, fit, size])

  useEffect(() => {
    let t = 0
    const onResize = () => {
      window.clearTimeout(t)
      t = window.setTimeout(() => setSize(window.innerWidth * 10000 + window.innerHeight), 200)
    }
    window.addEventListener('resize', onResize)
    return () => { window.clearTimeout(t); window.removeEventListener('resize', onResize) }
  }, [])

  useEffect(() => {
    if (doc) saver.report(1, page, doc.numPages)
  }, [page, doc])

  const goPage = (p: number) => {
    if (!doc) return
    const n = Math.max(0, Math.min(doc.numPages - 1, p))
    if (n === page) return
    setPage(n)
    setView(NO_ZOOM)
    if (stage.current) stage.current.scrollTop = 0
  }
  const step = (dir: 1 | -1) => {
    if (!doc) return
    if ((dir === 1 && page >= doc.numPages - 1)) toast('Last page')
    else goPage(page + dir)
  }

  const fitWidth = fit === 'width'
  const gestures = useStageGestures({
    el: stage, mode: 'ltr', view, setView, step, menu: () => setMenu(true), zoomable: !fitWidth, deps: [doc, fit],
  })

  const scrollBy = (dir: 1 | -1): boolean => {
    const el = stage.current
    if (!el || !fitWidth) return false
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 4
    if (dir === 1 && !atEnd) { el.scrollTop += el.clientHeight * 0.8; return true }
    if (dir === -1 && el.scrollTop > 0) { el.scrollTop -= el.clientHeight * 0.8; return true }
    return false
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
      case 'up': case 'down': {
        const dir = a === 'down' ? 1 : -1
        if (!scrollBy(dir)) step(dir)
        return true
      }
      case 'left': case 'right': { const s = keyStep(a, 'ltr'); if (s) step(s); return true }
      case 'next': step(1); return true
      case 'prev': step(-1); return true
      default: return false
    }
  }, props.active)

  const setFitMode = () => {
    const next = fit === 'screen' ? 'width' : 'screen'
    savePdfFit(next)
    setFit(next)
    setView(NO_ZOOM)
    toast(next === 'width' ? 'Fit width' : 'Fit page')
  }

  let body
  if (error) {
    body = (
      <div class="reader-msg">
        <p>{error}</p>
        <Button first onClick={() => nav.back()}>Back</Button>
      </div>
    )
  } else if (!doc) {
    body = <Spinner />
  } else {
    body = (
      <div class={'stage' + (fitWidth ? ' fit-width' : '')} ref={stage} onClick={gestures.onClick} onWheel={gestures.onWheel}>
        <div class="spread" style={isZoomed(view) ? { transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')' } : undefined}>
          <canvas class="page-img" ref={canvas} />
        </div>
      </div>
    )
  }

  return (
    <div class="reader-body">
      {body}
      {doc && busy ? <div class="reader-busy"><span class="spinner spinner-sm" /></div> : null}
      {doc && !menu ? <div class="reader-pageno glass-pill">{page + 1} / {count}</div> : null}
      <FullscreenChip fs={fs} />
      {menu ? (
        <BookMenu
          fs={fs}
          title={book.title}
          subtitle={'PDF · page ' + (page + 1) + ' of ' + count}
          value={page}
          max={Math.max(0, count - 1)}
          leftLabel={String(page + 1)}
          rightLabel={String(count)}
          onSeek={goPage}
          onClose={() => setMenu(false)}
          onBack={() => { saver.flush(); nav.back() }}
          onDetails={() => { saver.flush(); openDetail(nav, { name: 'bookDetail', id: book.id }) }}
          actions={<Button class="btn-sm btn-ghost btn-collapse" icon="layout" first label={fitWidth ? 'Fit width' : 'Fit page'} onClick={setFitMode}>{fitWidth ? 'Fit width' : 'Fit page'}</Button>}
        />
      ) : null}
    </div>
  )
}
