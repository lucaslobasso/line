// App shell: server connection gate, the screen stack, the shell nav (transit-ui <Nav>: side rail
// on wide screens and the TV, bottom bar on phones and portrait tablets), and the single place
// where key presses arrive (d-pad navigation via focus.ts).

import { createContext } from 'preact'
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { CompanionApi } from '../api/companion'
import { normalizeServer, originBase } from '../api/server'
import { SuwayomiApi } from '../api/suwayomi'
import type { MangaApi } from '../api/types'
import { offlineIndex, progressQueue, replayProgress } from '../offline/sync'
import { actionFor, exitApp, isTizen, registerRemoteKeys, webviewBridge } from '../platform'
import type { Action } from '../platform'
import { MangaReader } from '../reader/MangaReader'
import {
  loadJson, loadProfile, loadReaderPrefs, loadServer, saveJson, saveProfile, saveReaderPrefs, saveServer,
} from '../store'
import type { ReaderPrefs } from '../store'
import { BookScreen } from '../books/BookScreen'
import { BookDetailScreen } from './screens/BookDetail'
import { MENU_EVENT, Toast } from './components'
import { currentScope, ensureFocus, focusEl, focused, focusFirst, isShown, move, popScope, pushScope } from './focus'
import { LongPress } from './longpress'
import { BooksScreen } from './screens/Books'
import { BrowseScreen } from './screens/Browse'
import { Connect } from './screens/Connect'
import { DownloadsScreen } from './screens/Downloads'
import { GlobalSearch } from './screens/GlobalSearch'
import { HistoryScreen } from './screens/History'
import { HomeScreen } from './screens/Home'
import { LibraryScreen } from './screens/Library'
import { SeriesScreen } from './screens/Series'
import { SettingsScreen } from './screens/Settings'
import { SourceScreen } from './screens/Source'
import { EMPTY_UPDATES, sanitizeUpdates, visibleUpdates } from './screens/list-hide'
import { fetchSynced } from './synced-core'
import type { UpdatesHidden } from './screens/list-hide'
import { HIDDEN_KEY as UPDATES_HIDDEN_KEY, UpdatesScreen } from './screens/Updates'
import { inShell, rememberMainFocus } from './transit/src/focus-shell'
import { configureRemoteLog } from './transit/src/shell/remote-log'
import { AuthGate } from './transit/src/auth/gate'
import { deviceKey } from './transit/src/shell/shell'
import { startMediaToken } from '../api/gate'
import { markReady } from './transit/src/shell/shell'
import { listenDeepLinks } from './deep-link'
import type { DeepLinkTarget } from './deep-link'
import { WindowControls } from './transit/src/WindowControls'
import * as fullscreen from '../fullscreen'
import { Nav as ShellNav } from './transit/src/Nav'
import type { NavStatus } from './transit/src/Nav'
import { installKeysMode } from './transit/src/keys-mode'
import { TAB_ORDER, barOrder, navItems, startTab } from './tabs'
import { UpdateHost } from './update'
import { NightProvider } from './nightlight'
import { requestNightToggle } from '../nightlight'
import type { Tab } from './tabs'

export type { Tab }

export { VERSION } from '../version'

export type Route =
  | { name: 'tabs'; tab: Tab }
  | { name: 'series'; id: number }
  | { name: 'source'; id: string; query?: string; latest?: boolean }
  | { name: 'search'; query: string }
  /** The server's download queue (opened from Updates and Settings > Offline). */
  | { name: 'downloads' }
  /** New chapters of library series (the Manga tab's Updates button). */
  | { name: 'updates' }
  /** The last chapter read of each series (the Manga tab's History button). */
  | { name: 'history' }
  /** `keepPlace`: open a finished chapter where it was left, not at its start (resuming a caught-up series). */
  | { name: 'reader'; seriesId: number; chapterId: number; keepPlace?: boolean }
  /** A book from the Line companion. BookScreen (src/books/) picks the reader by format. */
  | { name: 'book'; id: string }
  /** A book's detail page (BookDetail): opens the reader. */
  | { name: 'bookDetail'; id: string }

interface Entry {
  key: number
  route: Route
}

export interface Nav {
  push(route: Route): void
  replace(route: Route): void
  /** Switches the tab (rail / bottom bar) and drops everything above the root. */
  tab(tab: Tab): void
  back(): void
  current(): Route
  /** The route right under the current one (null at the root). */
  below(): Route | null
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
  /** Unread chapters fetched since Updates was last opened (the Manga tab and Updates button badge). */
  newChapters: number
  /** Recounts the Updates badge now (resolves when the count is in). */
  checkUpdates(): Promise<void>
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
  // Text fields keep their keys; a range slider (the reader's page slider) takes the d-pad like
  // any other control (its own useKeys handler turns Left / Right into page steps).
  if (target && ((target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range') ||
    target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return
  const action = actionFor(e)
  if (!action) return
  document.documentElement.classList.add('keys')
  if (action !== 'enter') press.cancel()
  if (action === 'nightlight') {
    if (!e.repeat) requestNightToggle()
    e.preventDefault()
    return
  }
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

// ---- screens ------------------------------------------------------------------------

/**
 * One layer of the screen stack. Screens below the top one stay mounted but hidden, so going
 * back is instant and lands on the same item. The root is a base focus scope (`data-f-base`):
 * the shell nav joins its d-pad candidates.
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
      if (holder) {
        last.current = holder
        rememberMainFocus(holder)
      }
    }
    el.addEventListener('focusin', onFocusIn)
    return () => el.removeEventListener('focusin', onFocusIn)
  }, [])
  useEffect(() => {
    const el = ref.current
    if (!props.active || !el) return
    pushScope(el)
    // A tab switch made from the rail keeps focus on the rail.
    if (!inShell(document.activeElement as HTMLElement | null)) {
      if (!(last.current && el.contains(last.current) && focusEl(last.current))) {
        if (document.documentElement.classList.contains('keys')) ensureFocus()
      }
    }
    return () => {
      const f = focused()
      if (f && el.contains(f)) last.current = f
      popScope(el)
    }
  }, [props.active])
  return (
    <div ref={ref} data-f-base="" class={'screen ' + (props.class || '') + (props.active ? '' : ' screen-hidden')}>
      {props.children}
    </div>
  )
}

/** The tab whose nav item is lit: the ROOT of the stack, so it stays lit on pages opened from it. */
export function tabOf(r: Route): Tab {
  return r.name === 'tabs' ? r.tab : 'home'
}

/** Routes that take the whole screen: the nav hides (`.nav-off` on `.app-shell`). */
export function isImmersive(r: Route): boolean {
  return r.name === 'reader' || r.name === 'book'
}

/**
 * The root screen. Every tab visited so far stays mounted, hidden with display:none (so its
 * items drop out of the d-pad candidates), keeping scroll positions, filters and loaded data
 * across tab switches.
 */
function TabsRoot(props: { active: boolean; tab: Tab }) {
  const t = props.tab
  const [visited, setVisited] = useState<Tab[]>([t])
  const seen = visited.indexOf(t) >= 0 ? visited : visited.concat([t])
  useEffect(() => { if (seen !== visited) setVisited(seen) }, [t])
  // Where focus last was in each tab, so coming back to a tab returns there.
  const lastIn = useRef<{ [tab: string]: HTMLElement }>({})
  const panes = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = panes.current
    if (!box) return
    const onFocusIn = (e: FocusEvent) => {
      const el = e.target as HTMLElement
      const holder = el && el.closest ? (el.closest('[data-f]') as HTMLElement | null) : null
      const pane = el && el.closest ? (el.closest('.tab-pane') as HTMLElement | null) : null
      if (holder && pane) lastIn.current[pane.getAttribute('data-tab') || ''] = holder
    }
    box.addEventListener('focusin', onFocusIn)
    return () => box.removeEventListener('focusin', onFocusIn)
  }, [])
  useEffect(() => {
    if (!props.active) return
    const back = lastIn.current[t]
    const usable = !!back && back.isConnected && isShown(back)
    const f = focused()
    // Switched from the rail: focus stays there, and Right returns to this tab's last element.
    if (f && inShell(f)) {
      if (usable) rememberMainFocus(back)
      return
    }
    // Switched from inside the content (e.g. "Search sources" on an empty library): focus sits
    // on an element that is now hidden. Go to this tab's last element, else its start.
    if (!document.documentElement.classList.contains('keys')) return
    if (!f || !isShown(f)) {
      if (!(usable && focusEl(back))) focusFirst()
    }
  }, [t])
  const on = (id: Tab) => props.active && t === id
  return (
    <ScreenFrame active={props.active} class="tabs-root">
      <div class="tab-panes" ref={panes}>
      {TAB_ORDER.filter((id) => seen.indexOf(id) >= 0).map((id) => (
        <div key={id} class={'tab-pane' + (id === t ? '' : ' tab-pane-hidden')} data-tab={id}>
          {id === 'home' ? <HomeScreen active={on(id)} />
            : id === 'manga' ? <LibraryScreen active={on(id)} />
            : id === 'search' ? <BrowseScreen />
            : id === 'books' ? <BooksScreen active={on(id)} />
            : <SettingsScreen active={on(id)} />}
        </div>
      ))}
      </div>
    </ScreenFrame>

  )
}

/** When Updates was last opened (ms): the Manga badge counts unread chapters fetched since. */
const UPDATES_SEEN = 'updatesSeen'
const WEEK = 7 * 86400000

function Main(props: {
  server: string
  setServer(url: string | null): void
  companionOk: boolean
  booksEnabled: boolean
  /** No server answered but downloads exist: open on Settings > Offline. */
  offlineOnly?: boolean
}) {
  const manga = useMemo(() => new SuwayomiApi(props.server, isTizen && props.companionOk), [props.server, props.companionOk])
  const [profile, setProfileState] = useState(loadProfile)
  const companion = useMemo(() => new CompanionApi(props.server, profile), [props.server, profile])
  const [prefs, setPrefsState] = useState(loadReaderPrefs)
  const [start] = useState(() => (props.offlineOnly ? { tab: 'settings' as Tab } : startTab(location.search)))
  const [stack, setStack] = useState<Entry[]>(() => {
    const root: Entry = { key: 0, route: { name: 'tabs', tab: start.tab } }
    // A legacy ?tab=updates / ?tab=history: the Manga tab with that page on top.
    return start.open ? [root, { key: 1, route: { name: start.open } }] : [root]
  })
  const stackRef = useRef(stack)
  const nextKey = useRef(2)
  const useHistory = !isTizen

  const nav = useMemo<Nav & { pop(): void; open(t: DeepLinkTarget): void }>(() => {
    const apply = (next: Entry[]) => {
      stackRef.current = next
      setStack(next)
    }
    const entry = (route: Route): Entry => ({ key: nextKey.current++, route })
    const pop = () => {
      const s = stackRef.current
      if (s.length > 1) apply(s.slice(0, -1))
    }
    const n: Nav & { pop(): void; open(t: DeepLinkTarget): void } = {
      pop,
      // A Smart Hub Preview tile (deep-link.ts): the given tab with those pages on top, whatever was open.
      // The root keeps its key (TabsRoot stays mounted). TV only, where there is no browser history.
      open(t) {
        const s = stackRef.current
        apply([{ key: s[0].key, route: { name: 'tabs', tab: t.tab } } as Entry].concat(t.routes.map(entry)))
      },
      push(route) {
        apply(stackRef.current.concat([entry(route)]))
        if (useHistory) history.pushState({ companion: true }, '')
      },
      replace(route) {
        apply(stackRef.current.slice(0, -1).concat([entry(route)]))
      },
      // The root keeps its key: TabsRoot is never remounted, so the other tabs keep their state.
      // Tabs are not a back stack: switching replaces the root and pops what was above it.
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
      below() {
        const s = stackRef.current
        return s.length > 1 ? s[s.length - 2].route : null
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
  // Smart Hub Preview tile clicks (TV): a pending one from a cold launch arrives now (Main mounts only
  // after the PIN gate, the media token and the server probe), later ones while the app runs.
  useEffect(() => listenDeepLinks((t) => nav.open(t)), [])
  // The page opened on top at start (legacy ?tab=updates) gets its history entry, so Back returns to Manga.
  useEffect(() => { if (useHistory && start.open) history.pushState({ companion: true }, '') }, [])

  useKeys((a) => {
    if (a !== 'back') return false
    const s = stackRef.current
    if (s.length <= 1 && s[0].route.name === 'tabs' && (s[0].route as { tab: Tab }).tab !== 'home') {
      nav.tab('home')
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

  const current = tabOf(stack[0].route)

  // Updates badge (on Manga and its Updates button): unread chapters fetched since Updates was
  // last opened (one small query at start, every 15 minutes and on leaving a reader, so chapters
  // just read drop out; opening Updates clears it).
  const [newChapters, setNewChapters] = useState(0)
  const recheck = useRef<() => Promise<void>>(() => Promise.resolve())
  const topName = stack[stack.length - 1].route.name
  const wasReader = useRef(false)
  useEffect(() => {
    const reader = topName === 'reader' || topName === 'book'
    const left = wasReader.current && !reader
    wasReader.current = reader
    if (!left) return
    // After the reader's last progress write has landed.
    const t = window.setTimeout(() => recheck.current(), 1500)
    return () => window.clearTimeout(t)
  }, [topName])
  useEffect(() => {
    if (props.offlineOnly) return
    let live = true
    const check = recheck.current = () => {
      const seen = loadJson<number>(UPDATES_SEEN) || Date.now() - WEEK
      // Not what Clear / Remove hid on Updates (same logic as the list, shared across devices).
      const hiddenP = fetchSynced<UpdatesHidden>(props.companionOk ? companion : null, UPDATES_HIDDEN_KEY, sanitizeUpdates, EMPTY_UPDATES)
      return Promise.all([manga.updates(100), hiddenP]).then(([items, hidden]) => {
        if (!live) return
        setNewChapters(visibleUpdates(items, hidden, 'unread').filter((it) => it.chapter.fetchedAt > seen).length)
      }, () => undefined)
    }
    check()
    const timer = window.setInterval(check, 15 * 60000)
    return () => { live = false; window.clearInterval(timer) }
  }, [manga, companion, props.companionOk, props.offlineOnly])
  const onUpdates = stack[stack.length - 1].route.name === 'updates'
  useEffect(() => {
    if (!onUpdates) return
    saveJson(UPDATES_SEEN, Date.now())
    setNewChapters(0)
  }, [onUpdates])

  // ---- nav footer: Settings and the server state (the profile lives in Settings) ----
  // The browser going offline wins; otherwise what the start-up probe found.
  const [netOnline, setNetOnline] = useState(() => navigator.onLine !== false)
  useEffect(() => {
    const on = () => setNetOnline(true)
    const off = () => setNetOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  const serverUp = netOnline && !props.offlineOnly
  const status: NavStatus = {
    online: serverUp,
    text: serverUp ? 'Server online' : 'Server offline',
  }

  const onTab = (id: string, info: { reselect: boolean }) => {
    const s = stackRef.current
    if (!info.reselect) {
      nav.tab(id as Tab)
      return
    }
    // The current tab again: back to its root, or to the top of its list when already there.
    if (s.length > 1) {
      nav.tab(id as Tab)
      return
    }
    const pane = document.querySelector('.tab-pane[data-tab="' + id + '"]')
    const lists = pane ? pane.querySelectorAll('[data-vscroll]') : []
    for (let i = 0; i < lists.length; i++) (lists[i] as HTMLElement).scrollTop = 0
  }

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
    newChapters,
    checkUpdates: () => recheck.current(),
  }
  const navTabs = navItems(newChapters, props.booksEnabled)
  const top = stack.length - 1
  return (
    <Ctx.Provider value={ctx}>
      <NightProvider>
      <div class={'app-shell' + (isImmersive(stack[top].route) ? ' nav-off' : '')}>
        <ShellNav
          brand={{ name: 'Line', glyph: 'brand-line' }}
          items={navTabs.items}
          footerItems={navTabs.foot}
          barOrder={barOrder(navTabs)}
          status={status}
          current={current}
          onSelect={onTab}
          variant="glass"
        />
        <div class="app-stage">
          {stack.map((e, i) => {
            const active = i === top
            const r = e.route
            switch (r.name) {
              case 'tabs': return <TabsRoot key={e.key} active={active} tab={r.tab} />
              case 'series': return <SeriesScreen key={e.key} active={active} id={r.id} />
              case 'source': return <SourceScreen key={e.key} active={active} id={r.id} query={r.query} latest={r.latest} />
              case 'downloads': return <DownloadsScreen key={e.key} active={active} />
              case 'updates': return <UpdatesScreen key={e.key} active={active} />
              case 'history': return <HistoryScreen key={e.key} active={active} />
              case 'search': return <GlobalSearch key={e.key} active={active} query={r.query} />
              case 'reader': return <MangaReader key={e.key} active={active} seriesId={r.seriesId} chapterId={r.chapterId} keepPlace={r.keepPlace} />
              case 'book': return <BookScreen key={e.key} active={active} id={r.id} />
              case 'bookDetail': return <BookDetailScreen key={e.key} active={active} id={r.id} />
              default: return null
            }
          })}
        </div>
        {toastMsg ? <Toast key={toastMsg.n} text={toastMsg.text} /> : null}
        <UpdateHost serverUrl={props.server} hold={isImmersive(stack[top].route)} />
      </div>
      </NightProvider>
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

  // TV diagnostics go to the Line server's log (transit-ui shell/remote-log.ts); off without a server.
  useEffect(() => {
    configureRemoteLog(server || (originBase(location.protocol) != null ? location.origin : null), '', isTizen ? 'Samsung TV' : 'Browser', isTizen)
  }, [server])

  useEffect(() => {
    registerRemoteKeys()
    // The TV boot loader counts a freshly installed UI as good once it got this far.
    markReady()
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('keyup', onKeyUp)
    document.addEventListener('contextmenu', onContextMenu)
    const uninstallKeysMode = installKeysMode()
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('contextmenu', onContextMenu)
      uninstallKeysMode()
    }
  }, [])

  const setServer = (url: string | null) => {
    const v = url ? normalizeServer(url) : null
    saveServer(v)
    setServerState(v != null ? v : originBase(location.protocol))
  }

  // Windows app: the frameless window's caption (transit WindowControls), hidden while a reader is fullscreen.
  const [fs, setFs] = useState(fullscreen.isActive())
  useEffect(() => fullscreen.onChange(() => setFs(fullscreen.isActive())), [])
  return (
    <>
      {server == null
        // Tizen before an address is typed: nothing to sign in to yet.
        ? <Connect initial="" onRetry={() => undefined} onDone={(url) => setServer(url)} />
        // PIN gate (transit-ui section 12): the server decides; off, no user yet, a signed-in user or a device key opens the app.
        : (
          <AuthGate base={server} deviceKey={deviceKey()} appName="Line" glyph="brand-line">
            <AppBody server={server} setServer={setServer} />
          </AuthGate>
        )}
      <WindowControls webview={webviewBridge} hidden={fs} />
    </>
  )
}

/** The app once the gate is open: probes the server, then the connect screen or the tabs. */
function AppBody(props: { server: string; setServer(url: string | null): void }) {
  const { server, setServer } = props
  const [probe, setProbe] = useState<Probe | null>(null)
  // Installed TV app: media URLs carry a ?tt= token, so wait for the first one before anything loads images.
  const [tokenReady, setTokenReady] = useState(false)
  useEffect(() => {
    setTokenReady(false)
    return startMediaToken(server, () => setTokenReady(true))
  }, [server])

  useEffect(() => {
    if (!tokenReady) return
    let live = true
    setProbe(null)
    probeServer(server).then((p) => { if (live) setProbe(p) })
    return () => { live = false }
  }, [server, tokenReady])

  return appBody()

  function appBody() {
    if (!tokenReady) return <div class="boot"><div class="spinner" /></div>
    // Nothing answers but this device holds downloads: open them instead of the connect screen.
    const offlineOnly = !!probe && !probe.manga && !probe.companion && offlineIndex.list().length > 0
    if (offlineOnly) {
      return <Main key={'offline:' + server} server={server} setServer={setServer} companionOk={false} booksEnabled={false} offlineOnly />
    }
    if (probe && !probe.manga && !probe.companion) {
      return (
        <Connect
          initial={server}
          error={probe.error}
          onRetry={() => { setProbe(null); probeServer(server).then(setProbe) }}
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
}
