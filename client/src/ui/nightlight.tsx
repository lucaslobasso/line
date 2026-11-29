// The night light: synced setting + session override, the schedule clock, the two overlay layers.
// Mounted inside the app context (the synced state needs the companion) and wraps the whole shell.

import { createContext } from 'preact'
import { useContext, useEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import {
  DEFAULT_NIGHT, dimOpacity, effectiveNight, onNightToggle, sanitizeNight, toggleNight, warmthColor,
} from '../nightlight'
import type { NightLight, NightOverride } from '../nightlight'
import { Button } from './components'
import { useSyncedState } from './synced-state'

interface NightCtx {
  night: NightLight
  setNight(n: NightLight): void
  /** Shown right now (setting, schedule and session override). */
  active: boolean
  toggle(): void
  /** Settings shows the overlay while its night light section is open, even when inactive. */
  setPreview(on: boolean): void
}

const Ctx = createContext<NightCtx | null>(null)

export function useNight(): NightCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('No night light context')
  return c
}

export function NightProvider(props: { children?: ComponentChildren }) {
  const [night, setNight] = useSyncedState<NightLight>('nightlight', sanitizeNight, DEFAULT_NIGHT, true)
  const [override, setOverride] = useState<NightOverride>(null)
  const [now, setNow] = useState(() => new Date())
  const [preview, setPreview] = useState(false)

  // The schedule: re-check every minute and when the page comes back to the foreground.
  useEffect(() => {
    const tick = () => setNow(new Date())
    const t = window.setInterval(tick, 60000)
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', tick) }
  }, [])

  // Changing the shared mode (here or on another device) drops this session's flip.
  const mode = useRef(night.mode)
  useEffect(() => {
    if (mode.current !== night.mode) { mode.current = night.mode; setOverride(null) }
  }, [night.mode])

  const toggle = () => {
    const r = toggleNight(night, override, new Date())
    setOverride(r.override)
    if (r.night !== night) setNight(r.night)
  }
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  useEffect(() => onNightToggle(() => toggleRef.current()), [])

  const active = effectiveNight(night, override, now)
  const shown = active || preview
  useEffect(() => {
    const cl = document.documentElement.classList
    if (active) cl.add('nightlight')
    else cl.remove('nightlight')
  }, [active])

  const ctx: NightCtx = { night, setNight, active, toggle, setPreview }
  return (
    <Ctx.Provider value={ctx}>
      {props.children}
      {/* Two sibling fixed layers (no wrapper: a wrapper would isolate the multiply blend). */}
      {shown ? <div class="nightlight-warm" aria-hidden="true" style={{ background: warmthColor(night) }} /> : null}
      {shown && night.dim > 0 ? <div class="nightlight-dim" aria-hidden="true" style={{ opacity: dimOpacity(night) }} /> : null}
    </Ctx.Provider>
  )
}

/** Moon glyph (transit has none); same stroke style as the transit icons. */
export function MoonGlyph() {
  return (
    <svg class="icon" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">
      <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />
    </svg>
  )
}

/** The reader's quick toggle (top bar). */
export function NightButton() {
  const n = useNight()
  return (
    <Button class={'btn-icon btn-ghost' + (n.active ? ' is-on' : '')} glyph={<MoonGlyph />}
      label={n.active ? 'Night light off' : 'Night light on'} onClick={n.toggle} />
  )
}
