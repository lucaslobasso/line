// Touch and mouse input for a paged stage (the PDF and comic readers): taps by zone, swipes,
// pinch-zoom and pan, ctrl+wheel zoom. The maths is in paging.ts; this only wires events.
// (MangaReader has the same logic inline; it predates this hook.)

import { useEffect, useRef } from 'preact/hooks'
import { clampView, isZoomed, swipeStep, tapAction, zoomAt } from './paging'
import type { ReaderMode, View } from './paging'

export interface GestureOptions {
  /** The element receiving the gestures (may be null until the page is shown). */
  el: { current: HTMLElement | null }
  mode: ReaderMode
  view: View
  setView(v: View): void
  step(dir: 1 | -1): void
  menu(): void
  /** Pinch / pan / ctrl+wheel zoom allowed (off for fit-width, which scrolls natively). */
  zoomable: boolean
  /** Re-attach the listeners when these change (the element appeared, the mode changed). */
  deps: unknown[]
}

export function useStageGestures(o: GestureOptions): { onClick: (e: MouseEvent) => void; onWheel: (e: WheelEvent) => void } {
  const ref = useRef(o)
  ref.current = o
  const lastTouch = useRef(0)

  useEffect(() => {
    const el = o.el.current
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
      const c = ref.current
      if (e.touches.length === 2 && c.zoomable) {
        pinch = { d: dist(e.touches), v: c.view }
        pan = null
        moved = true
        return
      }
      const t = e.touches[0]
      startX = t.clientX
      startY = t.clientY
      startT = Date.now()
      moved = false
      pan = c.zoomable && isZoomed(c.view) ? { x: t.clientX, y: t.clientY, v: c.view } : null
    }
    const onMove = (e: TouchEvent) => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (pinch && e.touches.length === 2) {
        e.preventDefault()
        const r = el.getBoundingClientRect()
        const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left
        const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top
        ref.current.setView(zoomAt(pinch.v, dist(e.touches) / pinch.d, cx, cy, w, h))
        return
      }
      const t = e.touches[0]
      if (Math.abs(t.clientX - startX) > 10 || Math.abs(t.clientY - startY) > 10) moved = true
      if (pan) {
        e.preventDefault()
        ref.current.setView(clampView({ scale: pan.v.scale, x: pan.v.x + t.clientX - pan.x, y: pan.v.y + t.clientY - pan.y }, w, h))
      }
    }
    const onEnd = (e: TouchEvent) => {
      lastTouch.current = Date.now()
      if (pinch) {
        if (e.touches.length < 2) pinch = null
        return
      }
      const t = e.changedTouches[0]
      const c = ref.current
      if (!moved && Date.now() - startT < 500) {
        const r = el.getBoundingClientRect()
        const a = tapAction(t.clientX - r.left, t.clientY - r.top, r.width, r.height, c.mode)
        if (a === 'menu') c.menu()
        else c.step(a === 'next' ? 1 : -1)
        e.preventDefault()
        return
      }
      if (!pan) {
        const s = swipeStep(t.clientX - startX, t.clientY - startY, c.mode)
        if (s) c.step(s)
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
  }, o.deps)

  return {
    /** Mouse clicks (desktop, TV pointer): the same tap zones; touch already handled its taps. */
    onClick: (e) => {
      if (Date.now() - lastTouch.current < 800) return
      const c = ref.current
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
      const a = tapAction(e.clientX - r.left, e.clientY - r.top, r.width, r.height, c.mode)
      if (a === 'menu') c.menu()
      else c.step(a === 'next' ? 1 : -1)
    },
    onWheel: (e) => {
      const c = ref.current
      if (!c.zoomable || !e.ctrlKey) return
      e.preventDefault()
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
      c.setView(zoomAt(c.view, e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top, r.width, r.height))
    },
  }
}
