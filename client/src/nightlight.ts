// Warm "night light" (like Windows Night light): the model, the schedule and the quick-toggle rule (pure, tested). The overlay and the
// synced state live in ui/nightlight.tsx.

export type NightMode = 'off' | 'on' | 'schedule'

export interface NightLight {
  mode: NightMode
  /** 'HH:MM', 24 h. The schedule starts here (inclusive). */
  from: string
  /** 'HH:MM'. The schedule ends here (exclusive). */
  to: string
  /** Warmth in percent: 0 = 6500 K (no change) .. 100 = 1200 K (deep orange), like Windows Night light. */
  warmth: number
  /** Extra dimming in percent. */
  dim: number
}

export const WARMTH_MIN = 5
export const WARMTH_MAX = 100
/** Colour temperature at 0 % and 100 % warmth (the Windows Night light range). */
export const KELVIN_COOL = 6500
export const KELVIN_WARM = 1200
export const DIM_MIN = 0
export const DIM_MAX = 80
/** The slider step of both strengths. */
export const NIGHT_STEP = 5
/** The darkest the dim layer gets (at 100 %), so the screen never goes fully black. */
export const DIM_CAP = 0.85

export const DEFAULT_NIGHT: NightLight = { mode: 'off', from: '22:00', to: '07:00', warmth: 50, dim: 0 }

/** A per-session, per-device flip of the effective state (not synced). */
export type NightOverride = 'on' | 'off' | null

const MODES: NightMode[] = ['off', 'on', 'schedule']
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

function num(v: unknown, fallback: number, lo: number, hi: number): number {
  return typeof v === 'number' && isFinite(v) ? clamp(Math.round(v), lo, hi) : fallback
}

export function sanitizeNight(x: Partial<NightLight> | null): NightLight {
  const v: Partial<NightLight> = x && typeof x === 'object' ? x : {}
  return {
    mode: MODES.indexOf(v.mode as NightMode) >= 0 ? (v.mode as NightMode) : DEFAULT_NIGHT.mode,
    from: typeof v.from === 'string' && TIME.test(v.from) ? v.from : DEFAULT_NIGHT.from,
    to: typeof v.to === 'string' && TIME.test(v.to) ? v.to : DEFAULT_NIGHT.to,
    warmth: num(v.warmth, DEFAULT_NIGHT.warmth, WARMTH_MIN, WARMTH_MAX),
    dim: num(v.dim, DEFAULT_NIGHT.dim, DIM_MIN, DIM_MAX),
  }
}

/** 'HH:MM' to minutes since midnight. */
export function minutesOf(t: string): number {
  const m = TIME.exec(t)
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0
}

/** Whether the night light is on by its own setting (no override). */
export function isNightActive(n: NightLight, now: Date): boolean {
  if (n.mode === 'on') return true
  if (n.mode !== 'schedule') return false
  const from = minutesOf(n.from)
  const to = minutesOf(n.to)
  if (from === to) return false
  const cur = now.getHours() * 60 + now.getMinutes()
  return from < to ? cur >= from && cur < to : cur >= from || cur < to
}

/** What is shown: the session override wins over the setting. */
export function effectiveNight(n: NightLight, override: NightOverride, now: Date): boolean {
  return override ? override === 'on' : isNightActive(n, now)
}

/**
 * The quick toggle (reader button, N, yellow key). Always on: sets the shared mode to Off. Off or
 * Scheduled: flips what is shown for this session only, without touching the shared setting.
 */
export function toggleNight(n: NightLight, override: NightOverride, now: Date): { night: NightLight; override: NightOverride } {
  if (n.mode === 'on') return { night: Object.assign({}, n, { mode: 'off' as NightMode }), override: null }
  return { night: n, override: effectiveNight(n, override, now) ? 'off' : 'on' }
}

/** The colour temperature for a warmth percent (linear in kelvin, as Windows does). */
export const kelvinFor = (warmth: number): number => KELVIN_COOL - (warmth / 100) * (KELVIN_COOL - KELVIN_WARM)

/** Black-body colour of a temperature (Tanner Helland's fit, valid 1000-6600 K), as [r, g, b] 0-255. */
export function kelvinRgb(kelvin: number): [number, number, number] {
  const t = kelvin / 100
  const g = 99.4708025861 * Math.log(t) - 161.1195681661
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307
  const c = (x: number) => Math.round(clamp(x, 0, 255))
  return [255, c(t >= 66 ? 255 : g), c(b)]
}

/** The multiply layer's colour: white keeps the page, warmer colours cut blue first, then green. */
export function warmthColor(n: NightLight): string {
  const rgb = kelvinRgb(kelvinFor(n.warmth))
  return 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')'
}
export const dimOpacity = (n: NightLight): number => (n.dim / 100) * DIM_CAP

/** Slider steps <-> percent. */
export const warmthToStep = (v: number): number => Math.round((v - WARMTH_MIN) / NIGHT_STEP)
export const stepToWarmth = (s: number): number => WARMTH_MIN + s * NIGHT_STEP
export const WARMTH_STEPS = (WARMTH_MAX - WARMTH_MIN) / NIGHT_STEP
export const dimToStep = (v: number): number => Math.round((v - DIM_MIN) / NIGHT_STEP)
export const stepToDim = (s: number): number => DIM_MIN + s * NIGHT_STEP
export const DIM_STEPS = (DIM_MAX - DIM_MIN) / NIGHT_STEP

/** 48 half-hour choices for the schedule pickers. */
export function timeOptions(): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = []
  for (let i = 0; i < 48; i++) {
    const t = ('0' + Math.floor(i / 2)).slice(-2) + ':' + (i % 2 ? '30' : '00')
    out.push({ value: t, label: t })
  }
  return out
}

// ---- key bus: the EPUB iframe and the global key handler share one toggle ---------------------

const toggleListeners: (() => void)[] = []

export function onNightToggle(cb: () => void): () => void {
  toggleListeners.push(cb)
  return () => {
    const i = toggleListeners.indexOf(cb)
    if (i >= 0) toggleListeners.splice(i, 1)
  }
}

export function requestNightToggle(): void {
  toggleListeners.slice().forEach((l) => l())
}
