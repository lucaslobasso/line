// Small persistent state kept on the device. Storage can be missing or full (private
// windows, Tizen quirks), so every access is guarded and the app works without it.

import { parseMode } from './reader/paging'
import type { ReaderMode } from './reader/paging'
import { DEFAULT_LOOK, sanitizeLook, sanitizeOverride } from './reader/reader-prefs'
import type { ReaderLook } from './reader/reader-prefs'
import { sanitizeEpubPrefs } from './books/epub-prefs'
import type { EpubPrefs } from './books/epub-prefs'

const PREFIX = 'line.'

export function loadJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch (e) {
    return null
  }
}

export function saveJson(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined) localStorage.removeItem(PREFIX + key)
    else localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch (e) {
    // ignore
  }
}

// ---- server + profile ------------------------------------------------------------------

/** Server base URL typed in Settings / Connect; null = same origin (or ask, on Tizen). */
export function loadServer(): string | null {
  return loadJson<string>('server')
}

export function saveServer(url: string | null): void {
  saveJson('server', url)
}

export function loadProfile(): string {
  return loadJson<string>('profile') || 'default'
}

export function saveProfile(id: string): void {
  saveJson('profile', id)
}

// ---- reader ------------------------------------------------------------------------------

export interface ReaderPrefs extends ReaderLook {
  /** Mode for series without their own choice. */
  defaultMode: ReaderMode
  /** Double-page mode: the first page (cover) stands alone. */
  coverAlone: boolean
}

export const DEFAULT_READER_PREFS: ReaderPrefs = Object.assign({}, DEFAULT_LOOK, {
  defaultMode: 'rtl' as ReaderMode,
  coverAlone: true,
})

export function loadReaderPrefs(): ReaderPrefs {
  const p = loadJson<Partial<ReaderPrefs>>('reader') || {}
  const out: ReaderPrefs = Object.assign({}, DEFAULT_READER_PREFS, sanitizeLook(p))
  out.defaultMode = parseMode(p.defaultMode) || DEFAULT_READER_PREFS.defaultMode
  out.coverAlone = typeof p.coverAlone === 'boolean' ? p.coverAlone : DEFAULT_READER_PREFS.coverAlone
  return out
}

export function saveReaderPrefs(p: ReaderPrefs): void {
  saveJson('reader', p)
}

/** Reader look settings changed for one series only (null = follows the global ones). */
export function loadSeriesLook(seriesId: number): Partial<ReaderLook> | null {
  return sanitizeOverride(loadJson<unknown>('reader.series.' + seriesId))
}

export function saveSeriesLook(seriesId: number, look: Partial<ReaderLook> | null): void {
  saveJson('reader.series.' + seriesId, look)
}

/** The reading mode chosen for one series (Tachiyomi keeps it per series too). */
export function loadSeriesMode(seriesId: number): ReaderMode | null {
  return parseMode(loadJson<string>('mode.' + seriesId))
}

export function saveSeriesMode(seriesId: number, mode: ReaderMode | null): void {
  saveJson('mode.' + seriesId, mode)
}

// ---- books -------------------------------------------------------------------------------

/** EPUB font size, theme, margins and line height (one setting for every book). */
export function loadEpubPrefs(): EpubPrefs {
  return sanitizeEpubPrefs(loadJson<Partial<EpubPrefs>>('epub'))
}

export function saveEpubPrefs(p: EpubPrefs): void {
  saveJson('epub', p)
}

/** PDF page fit: the whole page, or the page width (scroll down). */
export function loadPdfFit(): 'screen' | 'width' {
  return loadJson<string>('pdf.fit') === 'width' ? 'width' : 'screen'
}

export function savePdfFit(fit: 'screen' | 'width'): void {
  saveJson('pdf.fit', fit)
}

/** The reading mode chosen for one comic book (CBZ/CBR); null = the reader default. */
export function loadBookMode(bookId: string): ReaderMode | null {
  return parseMode(loadJson<string>('bookmode.' + bookId))
}

export function saveBookMode(bookId: string, mode: ReaderMode): void {
  saveJson('bookmode.' + bookId, mode)
}

// ---- browse / library ----------------------------------------------------------------------

/** Source languages to show in Browse (empty = all). */
export function loadLanguages(): string[] {
  const saved = loadJson<string[]>('langs')
  if (saved) return saved
  // First run: English plus the device language, like Mihon (there are ~80 MangaDex languages).
  let device = 'en'
  try {
    device = (navigator.language || 'en').toLowerCase().split('-')[0]
  } catch (e) {
    // keep English
  }
  return device === 'en' ? ['en'] : ['en', device]
}

export function saveLanguages(langs: string[]): void {
  saveJson('langs', langs)
}

export type LibrarySort = 'title' | 'unread' | 'lastRead' | 'added' | 'latest'
export type LibraryMode = 'grid' | 'compact' | 'list'
export type LibrarySize = 's' | 'm' | 'l'

export interface LibraryView {
  sort: LibrarySort
  desc: boolean
  unreadOnly: boolean
  downloadedOnly: boolean
  /** Some chapter was read. */
  startedOnly: boolean
  /** Publication status completed / finished. */
  completedOnly: boolean
  /** Has bookmarked chapters. */
  bookmarkedOnly: boolean
  /** Index of the category tab last open. */
  tab: number
  mode: LibraryMode
  /** Cover size in the two grid modes. */
  size: LibrarySize
}

export const DEFAULT_LIBRARY_VIEW: LibraryView = {
  sort: 'title', desc: false, unreadOnly: false, downloadedOnly: false, startedOnly: false, completedOnly: false,
  bookmarkedOnly: false, tab: 0, mode: 'grid', size: 'm',
}

export function sanitizeLibraryView(p: Partial<LibraryView> | null): LibraryView {
  const v = Object.assign({}, DEFAULT_LIBRARY_VIEW, p || {})
  if (v.mode !== 'grid' && v.mode !== 'compact' && v.mode !== 'list') v.mode = 'grid'
  if (v.size !== 's' && v.size !== 'm' && v.size !== 'l') v.size = 'm'
  return v
}

export function loadLibraryView(): LibraryView {
  return sanitizeLibraryView(loadJson<Partial<LibraryView>>('library'))
}

export function saveLibraryView(v: LibraryView): void {
  saveJson('library', v)
}
