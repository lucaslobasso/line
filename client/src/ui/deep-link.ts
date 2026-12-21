// Samsung Smart Hub Preview tile clicks (transit-ui docs/integration.md section 14). The Line server's
// /tv/preview.json (server/Line.Server/Preview.cs) gives each tile an action_data:
//   {"a":"read","id":"<chapterId>","series":"<seriesId>"}  Continue reading: open that chapter
//   {"a":"book","id":"<bookId>"}                          Books in progress: open that book
// A click starts the TV app (the loader keeps the link pending until Main subscribes, so a cold launch
// waits for the PIN gate, the media token and the server probe) or resumes it (reload disabled) and
// fires again. Either way the stack becomes Home + the detail page + the reader, so Back walks out.

import { onDeepLink, parseDeepLink } from './transit/src/shell/shell'
import type { Route } from './app'
import type { Tab } from './tabs'

export interface DeepLinkTarget {
  /** The tab under everything (the stack's root). */
  tab: Tab
  /** Pushed above the root, last on top. */
  routes: Route[]
}

function positiveInt(v: string | undefined): number | null {
  if (!v || !/^\d+$/.test(v)) return null
  const n = parseInt(v, 10)
  return n > 0 && n <= 0x7fffffff ? n : null
}

/** What a tile's action_data opens; null for anything Line does not know (ignored). */
export function deepLinkTarget(data: string | null | undefined): DeepLinkTarget | null {
  const link = parseDeepLink(data)
  if (!link) return null
  if (link.a === 'read') {
    const chapterId = positiveInt(link.id)
    const seriesId = positiveInt(link.series)
    if (chapterId == null || seriesId == null) return null
    return {
      tab: 'home',
      routes: [{ name: 'series', id: seriesId }, { name: 'reader', seriesId: seriesId, chapterId: chapterId }],
    }
  }
  if (link.a === 'book') {
    const id = link.id
    if (!id || id.length > 128) return null
    return { tab: 'home', routes: [{ name: 'bookDetail', id: id }, { name: 'book', id: id }] }
  }
  return null
}

/**
 * Calls `open` for every tile click Line understands: the pending one (cold launch) at once, then each
 * click while the app runs. A no-op on the web and on TV loaders before SHELL_VERSION 3. `win` is for tests.
 */
export function listenDeepLinks(open: (t: DeepLinkTarget) => void, win?: unknown): () => void {
  return onDeepLink((data) => {
    const t = deepLinkTarget(data)
    if (t) open(t)
  }, win)
}
