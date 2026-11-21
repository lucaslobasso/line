// The root tabs (rail / bottom bar items). Pure, so it can be tested without a DOM.

export type Tab = 'library' | 'updates' | 'history' | 'browse' | 'books' | 'settings'

/** Every tab, in nav order (settings = "More", pinned at the bottom of the rail). */
export const TAB_ORDER: Tab[] = ['library', 'updates', 'history', 'browse', 'books', 'settings']

/** The tab to open on: `?tab=updates` (the PWA shortcuts in manifest.webmanifest), else Library. */
export function startTab(search: string): Tab {
  const m = /[?&]tab=([a-z]+)/.exec(search || '')
  const t = m ? (m[1] as Tab) : 'library'
  return TAB_ORDER.indexOf(t) >= 0 ? t : 'library'
}
