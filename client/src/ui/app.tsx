// App shell: server connection gate, the screen stack, the tab bar / side rail, and the single
// place where key presses arrive (d-pad navigation via focus.ts).

import { createContext } from 'preact'
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { CompanionApi } from '../api/companion'
import { normalizeServer, originBase } from '../api/server'
import { SuwayomiApi } from '../api/suwayomi'
import type { MangaApi } from '../api/types'
import { offlineIndex, progressQueue, replayProgress } from '../offline/sync'
import { actionFor, exitApp, isTizen, registerRemoteKeys } from '../platform'
import type { Action } from '../platform'
import { MangaReader } from '../reader/MangaReader'
import {
  loadProfile, loadReaderPrefs, loadServer, saveProfile, saveReaderPrefs, saveServer,
} from '../store'
import type { ReaderPrefs } from '../store'
import { BookScreen } from '../books/BookScreen'
import { MENU_EVENT, Toast } from './components'
import { currentScope, ensureFocus, focusEl, focused, move, popScope, pushScope } from './focus'
import { Icon } from './icons'
import type { IconName } from './icons'
import { LongPress } from './longpress'
import { BooksScreen } from './screens/Books'
import { BrowseScreen } from './screens/Browse'
import { Connect } from './screens/Connect'
import { GlobalSearch } from './screens/GlobalSearch'
import { HistoryScreen } from './screens/History'
import { LibraryScreen } from './screens/Library'
import { SeriesScreen } from './screens/Series'
import { SettingsScreen } from './screens/Settings'
import { SourceScreen } from './screens/Source'
import { UpdatesScreen } from './screens/Updates'

export const VERSION = '0.1.0'

export type Tab = 'library' | 'updates' | 'history' | 'browse' | 'books' | 'settings'

export type Route =
  | { name: 'tabs'; tab: Tab }
  | { name: 'series'; id: number }
  | { name: 'source'; id: string; query?: string; latest?: boolean }
  | { name: 'search'; query: string }
  | { name: 'reader'; seriesId: number; chapterId: number }
  /** A book from the Line companion. BookScreen (src/books/) picks the reader by format. */
  | { name: 'book'; id: string }

interface Entry {
  key: number
  route: Route
}

export interface Nav {
  push(route: Route): void
  replace(route: Route): void
  /** Switches the bottom tab / rail section and drops everything above it. */
  tab(tab: Tab): void
  back(): void
  current(): Route
}

export interface AppCtx {
  manga: MangaApi
  companion: CompanionApi
  /** Server base URL in use ('' = same origin). */
  server: string
  setServer(url: string | null): void
  /** The Line companion answered /api/health (books, profiles and imports work). */
  companionOk: boolean
  booksEnabled: boolean
  profile: string
  setProfile(id: string): void
  prefs: ReaderPrefs
  setPrefs(p: ReaderPrefs): void
  nav: Nav
  toast(text: string): void
}

const Ctx = createContext<AppCtx | null>(null)

export function useApp(): AppCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('No app context')
  return c
}

// ---- keys ---------------------------------------------------------------------------

type KeyHandler = (action: Action, e: KeyboardEvent) => boolean
const keyHandlers: KeyHandler[] = []

/** Lets a screen see key presses before the default navigation. Return true to consume. */
export function useKeys(handler: KeyHandler, active: boolean): void {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    if (!active) return
    const h: KeyHandler = (a, e) => ref.current(a, e)
    keyHandlers.push(h)
    return () => {
      const i = keyHandlers.indexOf(h)
      if (i >= 0) keyHandlers.splice(i, 1)
    }
  }, [active])
}

function openMenuOf(el: HTMLElement): void {
  let ev: Event
  try {
    ev = new CustomEvent(MENU_EVENT, { bubbles: true })
  } catch (e) {
    ev = document.createEvent('Event')
    ev.initEvent(MENU_EVENT, true, true)
  }
  el.dispatchEvent(ev)
}

// Enter on an element with actions (`data-menu`): a short press clicks on release, holding it
// opens the actions. Until a key release has been seen, Enter clicks on press.
let pressTarget: HTMLElement | null = null
let enterUpSeen = false
const press = new LongPress(
  () => { if (pressTarget && focused() === pressTarget) pressTarget.click() },
  () => { if (pressTarget && focused() === pressTarget) openMenuOf(pressTarget) },
)

function onKeyDown(e: KeyboardEvent): void {
  const target = e.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return
  const action = actionFor(e)
  if (!action) return
  document.documentElement.classList.add('keys')
  if (action !== 'enter') press.cancel()
  if (action === 'menu') {
    const el = focused()
    if (el && el.hasAttribute('data-menu')) {
      openMenuOf(el)
      e.preventDefault()
      return
    }
  }
  for (let i = keyHandlers.length - 1; i >= 0; i--) {
    if (keyHandlers[i](action, e)) {
      e.preventDefault()
      return
    }
  }
  if (action === 'left' || action === 'right' || action === 'up' || action === 'down') {
    move(action)
    e.preventDefault()
  } else if (action === 'enter') {
    const el = focused()
    e.preventDefault()
    if (el && enterUpSeen && el.hasAttribute('data-menu')) {
      if (!press.pending) pressTarget = el
      press.keyDown(e.repeat)
      return
    }
    if (el) el.click()
  } else if (action === 'back') {
    exitApp()
    e.preventDefault()
  }
}

function onKeyUp(e: KeyboardEvent): void {
  if (e.keyCode !== 13) return
  enterUpSeen = true
  if (press.pending) {
    press.keyUp()
    e.preventDefault()
  }
}

/** Long-press on touch (Chrome sends contextmenu) and right-click open an item's actions. */
function onContextMenu(e: MouseEvent): void {
  const t = e.target as HTMLElement | null
  const el = t && t.closest ? (t.closest('[data-menu]') as HTMLElement | null) : null
  const scope = currentScope()
  if (!el || !scope || !scope.contains(el)) return
  e.preventDefault()
  focusEl(el)
  openMenuOf(el)
}

function onPointer(): void {
  document.documentElement.classList.remove('keys')
}

// ---- screens ------------------------------------------------------------------------

/**
 * One layer of the screen stack. Screens below the top one stay mounted but hidden, so going
 * back is instant and lands on the same item.
 */
export function ScreenFrame(props: { active: boolean; class?: string; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null)
  const last = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as HTMLElement
      const holder = t && t.closest ? (t.closest('[data-f]') as HTMLElement | null) : null
      if (holder) last.current = holder
    }
    el.addEventListener('focusin', onFocusIn)
    return () => el.removeEventListener('focusin', onFocusIn)
  }, [])
  useEffect(() => {
    const el = ref.current
    if (!props.active || !el) return
    pushScope(el)
    if (!(last.current && el.contains(last.current) && focusEl(last.current))) {
      if (document.documentElement.classList.contains('keys')) ensureFocus()
    }
    return () => {
      const f = focused()
      if (f) last.current = f
      popScope(el)
    }
  }, [props.active])
  return (
    <div ref={ref} class={'screen ' + (props.class || '') + (props.active ? '' : ' screen-hidden')}>
      {props.children}
    </div>
  )
}

const TABS: { tab: Tab; label: string; icon: IconName }[] = [
  { tab: 'library', label: 'Library', icon: 'library' },
  { tab: 'updates', label: 'Updates', icon: 'updates' },
  { tab: 'history', label: 'History', icon: 'history' },
  { tab: 'browse', label: 'Browse', icon: 'browse' },
  { tab: 'books', label: 'Books', icon: 'books' },
  { tab: 'settings', label: 'More', icon: 'gear' },
]

/** Bottom bar on a tablet in portrait, side rail on wider screens and the TV (CSS decides). */
function TabBar(props: { current: Tab; onTab: (t: Tab) => void }) {
  return (
    <nav class="tabbar">
      <div class="tabbar-brand">Line</div>
      {TABS.map((t) => (
        <button
          key={t.tab}
          type="button"
          class={'tabbar-item' + (t.tab === props.current ? ' is-current' : '')}
          data-f=""
          data-fk={'tab-' + t.tab}
          tabIndex={-1}
          onClick={() => props.onTab(t.tab)}
        >
          <Icon name={t.icon} />
          <span class="tabbar-label">{t.label}</span>
        </button>
      ))}
    </nav>
  )
}

function TabsRoot(props: { active: boolean; tab: Tab; onTab: (t: Tab) => void }) {
  const t = props.tab
  return (
    <ScreenFrame active={props.active} class="with-tabbar">
      <TabBar current={t} onTab={props.onTab} />
      <div class="tab-body">
        {t === 'library' ? <LibraryScreen key="library" /> : null}
        {t === 'updates' ? <UpdatesScreen key="updates" /> : null}
        {t === 'history' ? <HistoryScreen key="history" active={props.active} /> : null}
        {t === 'browse' ? <BrowseScreen key="browse" /> : null}
        {t === 'books' ? <BooksScreen key="books" active={props.active} /> : null}
        {t === 'settings' ? <SettingsScreen key="settings" /> : null}
      </div>
    </ScreenFrame>
  )
}

function Main(props: {
  server: string
  setServer(url: string | null): void
  companionOk: boolean
  booksEnabled: boolean
  /** No server answered but downloads exist: open on More > Offline. */
  offlineOnly?: boolean
}) {
  const manga = useMemo(() => new SuwayomiApi(props.server, isTizen && props.companionOk), [props.server, props.companionOk])
  const [profile, setProfileState] = useState(loadProfile)
  const companion = useMemo(() => new CompanionApi(props.server, profile), [props.server, profile])
  const [prefs, setPrefsState] = useState(loadReaderPrefs)
  const [stack, setStack] = useState<Entry[]>([{ key: 0, route: { name: 'tabs', tab: props.offlineOnly ? 'settings' : 'library' } }])
  const stackRef = useRef(stack)
  const nextKey = useRef(1)
  const useHistory = !isTizen

  const nav = useMemo<Nav & { pop(): void }>(() => {
    const apply = (next: Entry[]) => {
      stackRef.current = next
      setStack(next)
    }
    const entry = (route: Route): Entry => ({ key: nextKey.current++, route })
    const pop = () => {
      const s = stackRef.current
      if (s.length > 1) apply(s.slice(0, -1))
    }
    const n: Nav & { pop(): void } = {
      pop,
      push(route) {
        apply(stackRef.current.concat([entry(route)]))
        if (useHistory) history.pushState({ companion: true }, '')
      },
      replace(route) {
        apply(stackRef.current.slice(0, -1).concat([entry(route)]))
      },
      tab(tab) {
        const s = stackRef.current
        const extra = s.length - 1
        apply([{ key: s[0].key, route: { name: 'tabs', tab } }])
        if (useHistory && extra > 0) history.go(-extra)
      },
      back() {
        if (stackRef.current.length <= 1) {
          exitApp()
          return
        }
        if (useHistory) history.back()
        else pop()
      },
      current() {
        const s = stackRef.current
        return s[s.length - 1].route
      },
    }
    return n
  }, [])

  // The browser's (and Android's) back button walks the stack. A popstate after nav.tab()
  // already trimmed the stack finds nothing to pop beyond the root.
  useEffect(() => {
    if (!useHistory) return
    const onPop = () => nav.pop()
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useKeys((a) => {
    if (a !== 'back') return false
    const s = stackRef.current
    if (s.length <= 1 && s[0].route.name === 'tabs' && (s[0].route as { tab: Tab }).tab !== 'library') {
      nav.tab('library')
      return true
    }
    nav.back()
    return true
  }, true)

  // Progress written while offline goes to the server once it is reachable again. Also when the
  // app started offline-only: the browser coming back online must not wait for a restart.
  // A replay that still cannot reach the server keeps the queue as it is. Suwayomi or the Line
  // server can also come back while the browser never went offline: retry now and then.
  useEffect(() => {
    const run = () => { replayProgress(manga, companion).then(undefined, () => undefined) }
    run()
    window.addEventListener('online', run)
    const timer = window.setInterval(() => { if (progressQueue.size() && navigator.onLine !== false) run() }, 30000)
    return () => {
      window.removeEventListener('online', run)
      window.clearInterval(timer)
    }
  }, [manga, companion, props.offlineOnly])

  const [toastMsg, setToastMsg] = useState<{ text: string; n: number } | null>(null)
  const toastTimer = useRef(0)
  const toast = (text: string) => {
    window.clearTimeout(toastTimer.current)
    setToastMsg((t) => ({ text, n: t ? t.n + 1 : 1 }))
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 3500)
  }
  useEffect(() => () => window.clearTimeout(toastTimer.current), [])

  const ctx: AppCtx = {
    manga,
    companion,
    server: props.server,
    setServer: props.setServer,
    companionOk: props.companionOk,
    booksEnabled: props.booksEnabled,
    profile,
    setProfile: (id) => {
      saveProfile(id)
      setProfileState(id)
    },
    prefs,
    setPrefs: (p) => {
      saveReaderPrefs(p)
      setPrefsState(p)
    },
    nav,
    toast,
  }
  const top = stack.length - 1
  return (
    <Ctx.Provider value={ctx}>
      {stack.map((e, i) => {
        const active = i === top
        const r = e.route
        switch (r.name) {
          case 'tabs': return <TabsRoot key={e.key} active={active} tab={r.tab} onTab={(t) => nav.tab(t)} />
          case 'series': return <SeriesScreen key={e.key} active={active} id={r.id} />
          case 'source': return <SourceScreen key={e.key} active={active} id={r.id} query={r.query} latest={r.latest} />
          case 'search': return <GlobalSearch key={e.key} active={active} query={r.query} />
          case 'reader': return <MangaReader key={e.key} active={active} seriesId={r.seriesId} chapterId={r.chapterId} />
          case 'book': return <BookScreen key={e.key} active={active} id={r.id} />
          default: return null
        }
      })}
      {toastMsg ? <Toast key={toastMsg.n} text={toastMsg.text} /> : null}
    </Ctx.Provider>
  )
}

// ---- connection gate ------------------------------------------------------------------

export interface Probe {
  /** Suwayomi answered through the proxy. */
  manga: boolean
  /** The Line companion answered /api/health. */
  companion: boolean
  booksEnabled: boolean
  error?: string
}

/**
 * Checks a server: the Line companion's /api/health first, then Suwayomi through the proxy
 * on its own (a dev setup with only the Vite proxy has no companion; manga still works).
 */
export function probeServer(base: string): Promise<Probe> {
  const api = new CompanionApi(base)
  const manga = new SuwayomiApi(base)
  const companion = api.health().then(
    (h) => api.config().then((c) => ({ ok: !!h.ok, books: !!c.booksEnabled }), () => ({ ok: !!h.ok, books: true })),
    () => ({ ok: false, books: false }),
  )
  const suwa = manga.serverVersion().then(() => true, () => false)
  return Promise.all([companion, suwa]).then(([c, m]) => ({
    manga: m,
    companion: c.ok,
    booksEnabled: c.ok && c.books,
    error: !m && !c.ok ? 'No Line server answered at ' + (base || location.origin) + '.' : undefined,
  }))
}

export function App() {
  const [server, setServerState] = useState<string | null>(() => {
    const saved = loadServer()
    return saved != null ? saved : originBase(location.protocol)
  })
  const [probe, setProbe] = useState<Probe | null>(null)

  useEffect(() => {
    registerRemoteKeys()
    if (isTizen) document.documentElement.classList.add('tv', 'keys')
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('keyup', onKeyUp)
    document.addEventListener('contextmenu', onContextMenu)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [])

  useEffect(() => {
    if (server == null) return
    let live = true
    setProbe(null)
    probeServer(server).then((p) => { if (live) setProbe(p) })
    return () => { live = false }
  }, [server])

  const setServer = (url: string | null) => {
    const v = url ? normalizeServer(url) : null
    saveServer(v)
    setServerState(v != null ? v : originBase(location.protocol))
  }

  // Nothing answers but this device holds downloads: open them instead of the connect screen.
  const offlineOnly = !!probe && !probe.manga && !probe.companion && offlineIndex.list().length > 0
  if (offlineOnly) {
    return <Main key={'offline:' + server} server={server || ''} setServer={setServer} companionOk={false} booksEnabled={false} offlineOnly />
  }
  if (server == null || (probe && !probe.manga && !probe.companion)) {
    return (
      <Connect
        initial={server || ''}
        error={probe ? probe.error : undefined}
        onRetry={() => { setProbe(null); probeServer(server || '').then(setProbe) }}
        onDone={(url) => setServer(url)}
      />
    )
  }
  if (!probe) return <div class="boot"><div class="spinner" /></div>
  return (
    <Main
      key={server}
      server={server}
      setServer={setServer}
      companionOk={probe.companion}
      booksEnabled={probe.booksEnabled || probe.companion}
    />
  )
}
