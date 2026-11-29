// EPUB reading preferences and the CSS rules epub.js applies to the book (pure, testable).

export type EpubTheme = 'dark' | 'sepia' | 'light'
export type EpubMargin = 'narrow' | 'normal' | 'wide'

export interface EpubPrefs {
  /** Font size in percent of the book's own. */
  fontSize: number
  theme: EpubTheme
  margin: EpubMargin
  lineHeight: number
}

export const DEFAULT_EPUB_PREFS: EpubPrefs = { fontSize: 110, theme: 'dark', margin: 'normal', lineHeight: 1.5 }

export const FONT_MIN = 70
export const FONT_MAX = 220
export const FONT_STEP = 10
export const LINE_HEIGHTS = [1.2, 1.35, 1.5, 1.7, 1.9]
export const THEMES: EpubTheme[] = ['dark', 'sepia', 'light']
export const MARGINS: EpubMargin[] = ['narrow', 'normal', 'wide']

/**
 * Book text: transit-ui's --font-reading stack (a serif), never the UI's Fira Code. The book's own
 * fonts still win where its CSS names them; this is the default for unstyled text. The value is
 * written out because the EPUB renders in an iframe that does not see the app's CSS variables.
 */
export const READING_FONT =
  'Georgia, "Iowan Old Style", "Palatino Linotype", "Book Antiqua", "Noto Serif", "DejaVu Serif", "Times New Roman", serif'

/** Page colours; dark matches the app (Line's --bg, a softened Light Yellow, the accent for links). */
export const THEME_COLORS: { [t in EpubTheme]: { bg: string; fg: string; link: string } } = {
  dark: { bg: '#201f1c', fg: '#e6e4cc', link: '#3ea36a' },
  // Line's palette paper: Light Yellow #fefee3 with Onyx text and Turf Green links (17.6:1, 6.0:1).
  sepia: { bg: '#fefee3', fg: '#171614', link: '#2c6e49' },
  light: { bg: '#ffffff', fg: '#1b1b1f', link: '#1a55c4' },
}

/** Side padding in px for each margin choice. */
export const MARGIN_PX: { [m in EpubMargin]: number } = { narrow: 12, normal: 40, wide: 96 }

export function clampFont(n: number): number {
  return Math.max(FONT_MIN, Math.min(FONT_MAX, Math.round(n)))
}

export function stepFont(size: number, dir: 1 | -1): number {
  return clampFont(size + dir * FONT_STEP)
}

/** Next item of a list after `cur`, wrapping around (a TV-friendly cycling control). */
export function cycle<T>(list: T[], cur: T): T {
  const i = list.indexOf(cur)
  return list[(i + 1) % list.length]
}

/** Fills in anything missing or invalid in saved preferences. */
export function sanitizeEpubPrefs(p: Partial<EpubPrefs> | null | undefined): EpubPrefs {
  const o = Object.assign({}, DEFAULT_EPUB_PREFS, p || {})
  o.fontSize = clampFont(Number(o.fontSize) || DEFAULT_EPUB_PREFS.fontSize)
  if (THEMES.indexOf(o.theme) < 0) o.theme = DEFAULT_EPUB_PREFS.theme
  if (MARGINS.indexOf(o.margin) < 0) o.margin = DEFAULT_EPUB_PREFS.margin
  if (!(o.lineHeight >= 1 && o.lineHeight <= 3)) o.lineHeight = DEFAULT_EPUB_PREFS.lineHeight
  return o
}

/** Rules for epub.js `rendition.themes.default(...)`. */
export function epubRules(p: EpubPrefs): { [selector: string]: { [prop: string]: string } } {
  const c = THEME_COLORS[p.theme]
  const pad = MARGIN_PX[p.margin] + 'px'
  return {
    html: { background: c.bg + ' !important' },
    body: {
      background: c.bg + ' !important',
      color: c.fg + ' !important',
      'font-family': READING_FONT,
      'line-height': String(p.lineHeight) + ' !important',

      'padding-left': pad + ' !important',
      'padding-right': pad + ' !important',
    },
    'p, li, div, span, h1, h2, h3, h4, h5, h6, blockquote': { color: c.fg + ' !important', 'line-height': String(p.lineHeight) + ' !important' },
    a: { color: c.link + ' !important' },
    img: { 'max-width': '100% !important' },
  }
}

/** Key for the generated `book.locations` cache so a book is only analysed once per device. */
export function locationsKey(bookId: string): string {
  return 'epub.locations.' + bookId
}

/** Reading percent (0..1) from a CFI's position, given a locations table. */
export function percentFromLocation(located: number | null | undefined, total: number): number {
  if (located == null || total <= 0) return 0
  return Math.max(0, Math.min(1, located / Math.max(1, total - 1)))
}
