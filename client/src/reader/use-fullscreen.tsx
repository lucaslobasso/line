// Shared by the four readers: the toggle, the "Tap for fullscreen" chip and leaving fullscreen
// with the reader. The saved pref is only changed by the toggle (never by Esc).

import { useEffect, useRef, useState } from 'preact/hooks'
import { Button } from '../ui/components'
import { enter, exit, fullscreenSupported, isActive, onChange } from '../fullscreen'
import { shouldApply, toggleTarget } from './fullscreen-toggle'

export interface ReaderFullscreen {
  supported: boolean
  on: boolean
  toggle: () => void
  /** True while the pref is on but the browser wanted a tap first. */
  needsTap: boolean
  tap: () => void
}

export function useReaderFullscreen(wanted: boolean, setWanted: (v: boolean) => void, active: boolean): ReaderFullscreen {
  const [on, setOn] = useState(isActive())
  const [needsTap, setNeedsTap] = useState(false)
  const applied = useRef<boolean | null>(null)
  const entered = useRef(false)

  useEffect(() => onChange(() => setOn(isActive())), [])

  const apply = (v: boolean) => {
    if (v) {
      entered.current = true
      enter().then(() => setNeedsTap(false), () => { entered.current = false; setNeedsTap(true) })
    } else {
      setNeedsTap(false)
      exit()
    }
  }

  // Opening the reader (or changing the pref from its settings) applies the pref.
  useEffect(() => {
    if (!fullscreenSupported || !active) return
    if (shouldApply(applied.current, wanted)) {
      applied.current = wanted
      if (wanted !== isActive()) apply(wanted)
    }
  }, [wanted, active])

  // Leaving the reader gives the app chrome back, if the reader took it away.
  useEffect(() => {
    if (active) return
    applied.current = null
    setNeedsTap(false)
    if (entered.current) {
      entered.current = false
      exit()
    }
  }, [active])
  useEffect(() => () => { if (entered.current) exit() }, [])

  return {
    supported: fullscreenSupported,
    on,
    needsTap,
    toggle: () => {
      const t = toggleTarget(isActive())
      applied.current = t
      apply(t)
      setWanted(t)
    },
    tap: () => {
      setNeedsTap(false)
      entered.current = true
      enter().then(undefined, () => undefined)
    },
  }
}

export function FullscreenButton(props: { fs: ReaderFullscreen }) {
  return (
    <Button class="btn-icon btn-ghost" icon={props.fs.on ? 'fullscreen-exit' : 'fullscreen'}
      label={props.fs.on ? 'Exit fullscreen' : 'Fullscreen'} onClick={props.fs.toggle} />
  )
}

export function FullscreenChip(props: { fs: ReaderFullscreen }) {
  if (!props.fs.needsTap || props.fs.on) return null
  return <button class="reader-fs-chip glass-pill" onClick={props.fs.tap}>Tap for fullscreen</button>
}
