// Shared building blocks of the screens. Everything focusable carries `data-f` so the d-pad
// navigation in focus.ts can reach it; nothing needs per-screen wiring.

import { useEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import type { Series } from '../api/types'
import { IME_CANCEL, IME_DONE } from '../platform'
import { useApp, useKeys } from './app'
import { ensureFocus, focusEl, focused, move, popScope, pushScope } from './focus'
import { Icon } from './icons'
import type { IconName } from './icons'

// ---- data -----------------------------------------------------------------------------

export interface AsyncState<T> {
  data: T | undefined
  error: Error | undefined
  loading: boolean
  /** Runs the request again, keeping the current data on screen meanwhile. */
  reload(): void
  /** Replaces the data locally (optimistic updates). */
  set(data: T): void
}

function toError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e))
}

/** Runs `fn` whenever `deps` change; results of superseded runs are dropped. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [state, setState] = useState<{ data?: T; error?: Error; loading: boolean }>({ loading: true })
  const fnRef = useRef(fn)
  fnRef.current = fn
  const gen = useRef(0)

  const run = (clear: boolean) => {
    const g = ++gen.current
    setState((s) => ({ data: clear ? undefined : s.data, loading: true }))
    fnRef.current().then(
      (data) => { if (g === gen.current) setState({ data, loading: false }) },
      (e) => { if (g === gen.current) setState((s) => ({ data: s.data, error: toError(e), loading: false })) },
    )
  }

  useEffect(() => {
    run(true)
  }, deps)
  useEffect(() => () => { gen.current++ }, [])

  return {
    data: state.data,
    error: state.error,
    loading: state.loading,
    reload: () => run(false),
    set: (data: T) => setState({ data, loading: false }),
  }
}

/** Calls `fn` each time `active` turns true again after having been false. */
export function useReactivated(active: boolean, fn: () => void): void {
  const was = useRef(active)
  useEffect(() => {
    if (active && !was.current) fn()
    was.current = active
  }, [active])
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

// ---- formatting -----------------------------------------------------------------------

export const COVER_WIDTH = 360

export function joinDot(parts: (string | undefined | null | false)[]): string {
  return parts.filter((p) => !!p).join(' · ')
}

/** "Today", "Yesterday", "3 days ago" or a date. */
export function relativeDate(ms: number, now = Date.now()): string {
  if (!ms) return ''
  const day = 86400000
  const startToday = new Date(now)
  startToday.setHours(0, 0, 0, 0)
  const diff = startToday.getTime() - ms
  if (diff <= 0) return 'Today'
  if (diff <= day) return 'Yesterday'
  const days = Math.ceil(diff / day)
  if (days < 7) return days + ' days ago'
  return new Date(ms).toLocaleDateString()
}

export function timeOfDay(ms: number): string {
  const d = new Date(ms)
  const m = d.getMinutes()
  return d.getHours() + ':' + (m < 10 ? '0' : '') + m
}

/** "Chapter 12" from the number, or the chapter name when the source gives none. */
export function chapterLabel(c: { name: string; number: number }): string {
  return c.name || (c.number >= 0 ? 'Chapter ' + c.number : 'Chapter')
}

// ---- small pieces ---------------------------------------------------------------------

/**
 * The one button. `class` adds variants from styles.css: btn-sm, btn-ghost, btn-chip (filter
 * chips and tabs, with is-current), btn-icon (icon only, give it a `label`), btn-danger.
 */
export function Button(props: {
  onClick: () => void
  children?: ComponentChildren
  primary?: boolean
  first?: boolean
  fk?: string
  class?: string
  disabled?: boolean
  current?: boolean
  icon?: IconName
  /** Accessible name, for icon-only buttons. */
  label?: string
}) {
  return (
    <button
      type="button"
      class={'btn' + (props.primary ? ' btn-primary' : '') + (props.current ? ' is-current' : '') +
        (props.class ? ' ' + props.class : '')}
      data-f=""
      data-fk={props.fk}
      data-f-first={props.first ? '' : undefined}
      tabIndex={-1}
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.current ? 'true' : undefined}
      aria-disabled={props.disabled ? 'true' : undefined}
      onClick={(e) => {
        e.stopPropagation()
        if (!props.disabled) props.onClick()
      }}
    >
      {props.icon ? <Icon name={props.icon} /> : null}
      {props.children != null ? <span class="btn-text">{props.children}</span> : null}
    </button>
  )
}

export function Spinner() {
  return <div class="spinner-wrap"><div class="spinner" /></div>
}

export function Message(props: { text: string; onRetry?: () => void; first?: boolean; children?: ComponentChildren }) {
  return (
    <div class="message">
      <p>{props.text}</p>
      {props.children}
      {props.onRetry ? <Button onClick={props.onRetry} first={props.first}>Retry</Button> : null}
    </div>
  )
}

/** Shows loading / error / content for an AsyncState. */
export function Loader<T>(props: { state: AsyncState<T>; children: (data: T) => ComponentChildren }) {
  const s = props.state
  if (s.data !== undefined) return <>{props.children(s.data)}</>
  if (s.error) return <Message text={errorText(s.error)} onRetry={s.reload} first />
  return <Spinner />
}

export function Toast(props: { text: string }) {
  return <div class="toast" role="status"><span class="toast-body">{props.text}</span></div>
}

/**
 * Name of the DOM event that asks an element for its actions. app.tsx sends it to the focused
 * `data-menu` element on a long Enter press or the Tools key, and on long-press / right-click.
 */
export const MENU_EVENT = 'linemenu'

/** Calls `fn` when the element receives MENU_EVENT. */
export function useMenuEvent(ref: { current: HTMLElement | null }, fn: (() => void) | undefined): void {
  const fnRef = useRef(fn)
  fnRef.current = fn
  const has = !!fn
  useEffect(() => {
    const el = ref.current
    if (!el || !has) return
    const h = () => { if (fnRef.current) fnRef.current() }
    el.addEventListener(MENU_EVENT, h)
    return () => el.removeEventListener(MENU_EVENT, h)
  }, [has])
}

/**
 * TV-friendly text input. Arrowing onto the field only highlights it; Enter (or a tap)
 * starts editing, so the TV's on-screen keyboard does not pop up while passing by.
 */
export function TextField(props: {
  value: string
  onInput: (v: string) => void
  onSubmit?: () => void
  placeholder?: string
  type?: 'text' | 'password' | 'url' | 'search'
  first?: boolean
  fk?: string
  icon?: IconName
  autoFocus?: boolean
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (props.autoFocus && input.current) input.current.focus()
  }, [])

  const leave = () => {
    if (input.current) input.current.blur()
    focusEl(wrap.current)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const k = e.keyCode
    if (k === 13 || k === IME_DONE) {
      e.stopPropagation()
      e.preventDefault()
      leave()
      if (props.onSubmit) props.onSubmit()
    } else if (k === 27 || k === IME_CANCEL || k === 10009) {
      e.stopPropagation()
      e.preventDefault()
      leave()
    } else if (k === 38 || k === 40) {
      e.stopPropagation()
      e.preventDefault()
      leave()
      move(k === 38 ? 'up' : 'down')
    }
  }

  return (
    <div
      ref={wrap}
      class="field"
      data-f=""
      data-fk={props.fk}
      data-f-first={props.first ? '' : undefined}
      tabIndex={-1}
      onClick={() => { if (input.current && document.activeElement !== input.current) input.current.focus() }}
    >
      {props.icon ? <Icon name={props.icon} /> : null}
      <input
        ref={input}
        type={props.type === 'password' ? 'password' : props.type === 'url' ? 'url' : 'text'}
        tabIndex={-1}
        value={props.value}
        placeholder={props.placeholder}
        autoComplete="off"
        autoCapitalize="off"
        spellcheck={false}
        enterKeyHint={props.type === 'search' ? 'search' : 'done'}
        onInput={(e) => props.onInput((e.currentTarget as HTMLInputElement).value)}
        onKeyDown={onKeyDown}
      />
    </div>
  )
}

/** A row of chips that act as tabs (categories, Popular/Latest/Search). Scrolls sideways. */
export function ChipTabs<T extends string | number>(props: {
  items: { id: T; label: string; badge?: number }[]
  current: T
  onSelect: (id: T) => void
  fkPrefix?: string
}) {
  return (
    <div class="chips" data-hscroll="">
      {props.items.map((it) => (
        <Button
          key={String(it.id)}
          class="btn-chip"
          current={it.id === props.current}
          fk={props.fkPrefix ? props.fkPrefix + it.id : undefined}
          onClick={() => props.onSelect(it.id)}
        >
          {it.label}
          {it.badge ? <span class="chip-badge">{it.badge}</span> : null}
        </Button>
      ))}
    </div>
  )
}

/** The bar at the top of a pushed screen: back, title, actions. */
export function Header(props: { title: string; subtitle?: string; back?: boolean; children?: ComponentChildren }) {
  const { nav } = useApp()
  return (
    <header class="header">
      {props.back ? <Button class="btn-icon btn-ghost" icon="back" label="Back" onClick={() => nav.back()} /> : null}
      <div class="header-title">
        <h1>{props.title}</h1>
        {props.subtitle ? <div class="header-sub">{props.subtitle}</div> : null}
      </div>
      <div class="header-actions">{props.children}</div>
    </header>
  )
}

// ---- covers ---------------------------------------------------------------------------

export function Cover(props: { path: string; title: string; width?: number }) {
  const { manga } = useApp()
  const [bad, setBad] = useState('')
  const src = props.path ? manga.imageUrl(props.path, props.width || COVER_WIDTH) : ''
  return (
    <div class="cover">
      {src && src !== bad
        ? <img class="cover-img" src={src} alt="" loading="lazy" onError={() => setBad(src)} />
        : <div class="cover-fallback">{props.title}</div>}
    </div>
  )
}

/** A cover card in a grid. `badge` = unread count; `dim` marks series already in the library. */
export function SeriesCard(props: {
  series: Series
  onSelect: (s: Series) => void
  onMenu?: (s: Series) => void
  badge?: number
  badge2?: number
  inLibrary?: boolean
  first?: boolean
  fk?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const s = props.series
  const onMenu = props.onMenu
  useMenuEvent(ref, onMenu ? () => onMenu(s) : undefined)
  return (
    <div
      ref={ref}
      class={'card' + (props.inLibrary ? ' card-in-library' : '')}
      data-f=""
      data-fk={props.fk}
      data-f-first={props.first ? '' : undefined}
      data-menu={onMenu ? '' : undefined}
      tabIndex={-1}
      onClick={() => props.onSelect(s)}
    >
      <Cover path={s.coverPath} title={s.title} />
      <div class="card-badges">
        {props.badge ? <span class="badge badge-unread">{props.badge}</span> : null}
        {props.badge2 ? <span class="badge badge-dl">{props.badge2}</span> : null}
        {props.inLibrary ? <span class="badge badge-lib">In library</span> : null}
      </div>
      <div class="card-title">{s.title}</div>
    </div>
  )
}

/** A responsive grid of covers (CSS grid; columns follow the screen width). */
export function CoverGrid(props: { children: ComponentChildren }) {
  return <div class="grid">{props.children}</div>
}

/** Calls `onMore` when the scroll container gets near its end (infinite lists on touch). */
export function useNearEnd(ref: { current: HTMLElement | null }, onMore: () => void, deps: unknown[]): void {
  const fn = useRef(onMore)
  fn.current = onMore
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => {
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - el.clientHeight * 0.75) fn.current()
    }
    el.addEventListener('scroll', check)
    return () => el.removeEventListener('scroll', check)
  }, deps)
}

// ---- sheets (modal panels) -------------------------------------------------------------

/**
 * A modal panel from the bottom (tablet) or the side (TV, desktop). Confines d-pad focus to
 * itself while open; Back or a tap outside closes it.
 */
export function Sheet(props: { title?: string; onClose: () => void; children: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const prev = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    prev.current = focused()
    pushScope(el)
    if (document.documentElement.classList.contains('keys')) ensureFocus()
    return () => {
      popScope(el)
      if (prev.current) focusEl(prev.current)
    }
  }, [])
  useKeys((a) => {
    if (a === 'back') {
      props.onClose()
      return true
    }
    return false
  }, true)
  return (
    <div class="sheet-backdrop" onClick={props.onClose}>
      <div class={'sheet' + (props.wide ? ' sheet-wide' : '')} ref={ref} onClick={(e) => e.stopPropagation()}>
        {props.title ? <h2 class="sheet-title">{props.title}</h2> : null}
        <div class="sheet-body" data-vscroll="">{props.children}</div>
      </div>
    </div>
  )
}

/** A full-width row in a sheet or a settings list. */
export function Row(props: {
  label: ComponentChildren
  sub?: ComponentChildren
  icon?: IconName
  onClick: () => void
  end?: ComponentChildren
  first?: boolean
  danger?: boolean
  current?: boolean
  fk?: string
}) {
  return (
    <div
      class={'row' + (props.danger ? ' row-danger' : '') + (props.current ? ' is-current' : '')}
      data-f=""
      data-fk={props.fk}
      data-f-first={props.first ? '' : undefined}
      tabIndex={-1}
      role="button"
      onClick={props.onClick}
    >
      {props.icon ? <Icon name={props.icon} /> : null}
      <div class="row-main">
        <div class="row-label">{props.label}</div>
        {props.sub ? <div class="row-sub">{props.sub}</div> : null}
      </div>
      {props.end != null ? <div class="row-end">{props.end}</div> : null}
    </div>
  )
}

export function Toggle(props: { on: boolean }) {
  return <span class={'toggle' + (props.on ? ' is-on' : '')}><span /></span>
}

/** Cycles through `options` on each press (TV friendly replacement for a select). */
export function Choice<T extends string | number>(props: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  first?: boolean
}) {
  const i = props.options.findIndex((o) => o.value === props.value)
  const cur = props.options[i >= 0 ? i : 0]
  return (
    <Row
      label={props.label}
      first={props.first}
      end={<span class="choice">{cur ? cur.label : ''}</span>}
      onClick={() => props.onChange(props.options[(i + 1) % props.options.length].value)}
    />
  )
}
