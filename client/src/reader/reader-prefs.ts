// The look-and-feel settings of the manga reader, kept free of the DOM so they can be tested:
// defaults, sanitising whatever storage returned, the per-series override, and the small
// helpers the reader and its settings sheet share.

export type FitMode = 'screen' | 'width' | 'height' | 'original'
export type Background = 'black' | 'gray' | 'white' | 'auto'

/** What the in-reader settings sheet edits. Each key can be overridden for one series. */
export interface ReaderLook {
  fit: FitMode
  /** 20..100 (%); below 100 a black overlay dims the page. */
  brightness: number
  background: Background
  /** Swap the previous / next tap zones. */
  invertTaps: boolean
  /** Hold the screen on while reading (Wake Lock; the TV screen saver). */
  keepAwake: boolean
  pageNumber: boolean
  /** Open readers fullscreen (the toggle in the reader's top bar saves it). */
  fullscreen: boolean
  /** Pages fetched ahead of the current one. */
  preload: number
}

export const FITS: FitMode[] = ['screen', 'width', 'height', 'original']
export const BACKGROUNDS: Background[] = ['black', 'gray', 'white', 'auto']
export const PRELOADS = [2, 4, 6, 10]

export const FIT_LABEL: { [f in FitMode]: string } = { screen: 'Screen', width: 'Width', height: 'Height', original: 'Original' }
export const BACKGROUND_LABEL: { [b in Background]: string } = { black: 'Black', gray: 'Dark gray', white: 'White', auto: 'Auto' }

export const BRIGHTNESS_MIN = 20
export const BRIGHTNESS_STEP = 5

export const DEFAULT_LOOK: ReaderLook = {
  fit: 'screen',
  brightness: 100,
  background: 'black',
  invertTaps: false,
  keepAwake: true,
  pageNumber: true,
  fullscreen: false,
  preload: 4,
}

export const LOOK_KEYS = Object.keys(DEFAULT_LOOK) as (keyof ReaderLook)[]

function valid(k: keyof ReaderLook, v: unknown): boolean {
  switch (k) {
    case 'fit': return FITS.indexOf(v as FitMode) >= 0
    case 'background': return BACKGROUNDS.indexOf(v as Background) >= 0
    case 'brightness': return typeof v === 'number' && isFinite(v)
    case 'preload': return typeof v === 'number' && v >= 0 && v <= 20
    default: return typeof v === 'boolean'
  }
}

function clean(k: keyof ReaderLook, v: unknown): unknown {
  if (k === 'brightness') return clampBrightness(v as number)
  if (k === 'preload') return Math.round(v as number)
  return v
}

/** Fills the gaps and drops invalid values; `base` supplies what is missing. */
export function sanitizeLook(raw: unknown, base: ReaderLook = DEFAULT_LOOK): ReaderLook {
  return Object.assign({}, base, sanitizeOverride(raw) || {})
}

/** Keeps only the valid keys of a stored per-series override; null when nothing is left. */
export function sanitizeOverride(raw: unknown): Partial<ReaderLook> | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { [k: string]: unknown }
  const out: { [k: string]: unknown } = {}
  let n = 0
  LOOK_KEYS.forEach((k) => {
    if (valid(k, r[k])) {
      out[k] = clean(k, r[k])
      n++
    }
  })
  return n ? (out as Partial<ReaderLook>) : null
}

/** The settings in force: the global ones with the series override on top. */
export function effectiveLook(global: ReaderLook, override: Partial<ReaderLook> | null): ReaderLook {
  return override ? Object.assign({}, global, override) : global
}

export function clampBrightness(v: number): number {
  return Math.max(BRIGHTNESS_MIN, Math.min(100, Math.round(v)))
}

/** Slider position (0..16) <-> brightness (20..100 in steps of 5). */
export function brightnessToStep(b: number): number {
  return Math.round((clampBrightness(b) - BRIGHTNESS_MIN) / BRIGHTNESS_STEP)
}
export function stepToBrightness(s: number): number {
  return clampBrightness(BRIGHTNESS_MIN + s * BRIGHTNESS_STEP)
}
export const BRIGHTNESS_STEPS = (100 - BRIGHTNESS_MIN) / BRIGHTNESS_STEP

/** Opacity of the black overlay that dims the page (0 = untouched). */
export function dimOpacity(brightness: number): number {
  return (100 - clampBrightness(brightness)) / 100
}

/** The page colour behind the images; `auto` follows the device theme (black without one). */
export function resolveBackground(b: Background, prefersDark: boolean | null): 'black' | 'gray' | 'white' {
  if (b !== 'auto') return b
  return prefersDark === false ? 'white' : 'black'
}

/** Swaps previous / next (the menu zone stays). */
export function invertTap<T extends string>(action: T | 'next' | 'prev' | 'menu', on: boolean): T | 'next' | 'prev' | 'menu' {
  if (!on) return action
  return action === 'next' ? 'prev' : action === 'prev' ? 'next' : action
}

/** Fits that scroll sideways instead of fitting the screen width. */
export function scrollsSideways(fit: FitMode): boolean {
  return fit === 'height' || fit === 'original'
}
