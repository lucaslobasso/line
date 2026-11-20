// Small persistent state kept on the device. Storage can be missing or full (private
// windows, Tizen quirks), so every access is guarded and the app works without it.

import { parseMode } from './reader/paging'
import type { ReaderMode } from './reader/paging'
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

export interface ReaderPrefs {
  /** Mode for series without their own choice. */
  defaultMode: ReaderMode
  /** Pages fetched ahead of the current one. */
  preload: number
  /** Paged modes: fit the page to the screen, or to its width (scroll down long pages). */
  fit: 'screen' | 'width'
  /** Double-page mode: the first page (cover) stands alone. */
  coverAlone: boolean
  /** Show the page number at the bottom while reading. */
  pageNumber: boolean
}

export const DEFAULT_READER_PREFS: ReaderPrefs = {
  defaultMode: 'rtl',
  preload: 4,
  fit: 'screen',
  coverAlone: true,
  pageNumber: true,
}

export function loadReaderPrefs(): ReaderPrefs {
  const p = loadJson<Partial<ReaderPrefs>>('reader') || {}
  const out: ReaderPrefs = Object.assign({}, DEFAULT_READER_PREFS, p)
  out.defaultMode = parseMode(out.defaultMode) || DEFAULT_READER_PREFS.defaultMode
  return out
}

export function saveReaderPrefs(p: ReaderPrefs): void {
  saveJson('reader', p)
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

export interface LibraryView {
  sort: LibrarySort
  desc: boolean
  unreadOnly: boolean
  downloadedOnly: boolean
  /** Index of the category tab last open. */
  tab: number
}

export const DEFAULT_LIBRARY_VIEW: LibraryView = { sort: 'title', desc: false, unreadOnly: false, downloadedOnly: false, tab: 0 }

export function loadLibraryView(): LibraryView {
  return Object.assign({}, DEFAULT_LIBRARY_VIEW, loadJson<Partial<LibraryView>>('library') || {})
}

export function saveLibraryView(v: LibraryView): void {
  saveJson('library', v)
}
