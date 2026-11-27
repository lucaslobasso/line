// The root tabs (rail / bottom bar items). Pure, so it can be tested without a DOM.

import type { NavItem } from './transit/src/Nav'
import { centerOrder } from './transit/src/nav-order'

export type Tab = 'search' | 'home' | 'manga' | 'books' | 'settings'

/** Every tab, in rail order (settings pinned at the bottom of the rail, above the clock). */
export const TAB_ORDER: Tab[] = ['search', 'home', 'manga', 'books', 'settings']

/** Where the app opens: a tab, and optionally a page of the Manga tab on top of it. */
export interface Start {
  tab: Tab
  open?: 'updates' | 'history'
}

/**
 * `?tab=...` (the PWA shortcuts in manifest.webmanifest), else Home. The tab names before 0.3.2
 * still work: library -> Manga, browse -> Search, updates / history -> Manga with that page
 * open, more -> Settings.
 */
export function startTab(search: string): Start {
  const m = /[?&]tab=([a-z]+)/.exec(search || '')
  const t = m ? m[1] : ''
  if (t === 'updates' || t === 'history') return { tab: 'manga', open: t }
  if (t === 'library') return { tab: 'manga' }
  if (t === 'browse') return { tab: 'search' }
  if (t === 'more') return { tab: 'settings' }
  return { tab: TAB_ORDER.indexOf(t as Tab) >= 0 ? (t as Tab) : 'home' }
}

/**
 * The nav, top to bottom: Search (the sources: browse and search), Home, Manga (the library;
 * the badge counts new chapters), Books (while books are on), and Settings in the footer.
 */
export function navItems(newChapters: number, booksEnabled: boolean): { items: NavItem[]; foot: NavItem[] } {
  return {
    items: [
      { id: 'search', label: 'Search', icon: 'search' },
      { id: 'home', label: 'Home', icon: 'home' },
      { id: 'manga', label: 'Manga', icon: 'library', badge: newChapters },
      { id: 'books', label: 'Books', icon: 'book', hidden: !booksEnabled },
    ],
    foot: [{ id: 'settings', label: 'Settings', icon: 'settings' }],
  }
}

/** The phone bar's order: Home, Manga, Search, Books, Settings (Search in the middle slot). */
export function barOrder(nav: { items: NavItem[]; foot: NavItem[] }): string[] {
  return centerOrder(nav.items.concat(nav.foot).filter((i) => !i.hidden).map((i) => i.id), 'search')
}
