import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_NIGHT, dimOpacity, effectiveNight, isNightActive, kelvinFor, kelvinRgb, onNightToggle, requestNightToggle, sanitizeNight,
  timeOptions, toggleNight, warmthColor,
} from './nightlight'
import type { NightLight } from './nightlight'

const at = (h: number, m = 0) => new Date(2026, 0, 1, h, m)
const night = (p: Partial<NightLight>): NightLight => Object.assign({}, DEFAULT_NIGHT, p)

describe('sanitizeNight', () => {
  it('falls back to the defaults for garbage', () => {
    expect(sanitizeNight(null)).toEqual(DEFAULT_NIGHT)
    expect(sanitizeNight({ mode: 'x', from: '25:00', to: '7:5', warmth: 'a', dim: NaN } as never)).toEqual(DEFAULT_NIGHT)
    expect(sanitizeNight('str' as never)).toEqual(DEFAULT_NIGHT)
  })
  it('keeps valid values and clamps the strengths', () => {
    expect(sanitizeNight({ mode: 'schedule', from: '21:30', to: '06:00', warmth: 55, dim: 40 }))
      .toEqual({ mode: 'schedule', from: '21:30', to: '06:00', warmth: 55, dim: 40 })
    const c = sanitizeNight({ warmth: 500, dim: -5 })
    expect(c.warmth).toBe(100)
    expect(c.dim).toBe(0)
    expect(sanitizeNight({ warmth: 1, dim: 99 })).toMatchObject({ warmth: 5, dim: 80 })
    // The old red-tint setting is dropped: warmth starts at the default.
    expect(sanitizeNight({ red: 70 } as never).warmth).toBe(50)
  })
})

describe('isNightActive', () => {
  it('off never, on always', () => {
    expect(isNightActive(night({ mode: 'off' }), at(23))).toBe(false)
    expect(isNightActive(night({ mode: 'on' }), at(12))).toBe(true)
  })
  it('same-day window: from inclusive, to exclusive', () => {
    const n = night({ mode: 'schedule', from: '09:00', to: '17:00' })
    expect(isNightActive(n, at(8, 59))).toBe(false)
    expect(isNightActive(n, at(9, 0))).toBe(true)
    expect(isNightActive(n, at(16, 59))).toBe(true)
    expect(isNightActive(n, at(17, 0))).toBe(false)
  })
  it('window wrapping past midnight', () => {
    const n = night({ mode: 'schedule', from: '22:00', to: '07:00' })
    expect(isNightActive(n, at(21, 59))).toBe(false)
    expect(isNightActive(n, at(22, 0))).toBe(true)
    expect(isNightActive(n, at(0, 0))).toBe(true)
    expect(isNightActive(n, at(6, 59))).toBe(true)
    expect(isNightActive(n, at(7, 0))).toBe(false)
    expect(isNightActive(n, at(12))).toBe(false)
  })
  it('from === to is never', () => {
    const n = night({ mode: 'schedule', from: '10:00', to: '10:00' })
    expect(isNightActive(n, at(10, 0))).toBe(false)
    expect(isNightActive(n, at(3))).toBe(false)
  })
})

describe('toggleNight', () => {
  it('always on: sets the shared mode to off, no override', () => {
    const r = toggleNight(night({ mode: 'on' }), null, at(12))
    expect(r.night.mode).toBe('off')
    expect(r.override).toBeNull()
  })
  it('off: flips a session override on, then off again, never the setting', () => {
    const n = night({ mode: 'off' })
    const a = toggleNight(n, null, at(12))
    expect(a.night).toBe(n)
    expect(a.override).toBe('on')
    expect(effectiveNight(n, a.override, at(12))).toBe(true)
    expect(toggleNight(n, a.override, at(12)).override).toBe('off')
  })
  it('scheduled: flips the current effective state', () => {
    const n = night({ mode: 'schedule', from: '22:00', to: '07:00' })
    expect(toggleNight(n, null, at(23)).override).toBe('off')
    expect(toggleNight(n, null, at(12)).override).toBe('on')
    expect(toggleNight(n, 'off', at(23)).override).toBe('on')
  })
})

describe('layers and options', () => {
  it('opacities', () => {
    expect(dimOpacity(night({ dim: 80 }))).toBeCloseTo(0.68)
  })
  it('warmth follows the Windows Night light range', () => {
    expect(kelvinFor(0)).toBe(6500)
    expect(kelvinFor(100)).toBe(1200)
    expect(kelvinFor(50)).toBe(3850)
    // Near white when cool, blue cut first, deep orange (no blue, little green) at the warm end.
    const cool = kelvinRgb(6500)
    expect(cool[1]).toBeGreaterThan(245)
    expect(cool[2]).toBeGreaterThan(240)
    const mid = kelvinRgb(3850)
    expect(mid[0]).toBe(255)
    expect(mid[1]).toBeGreaterThan(mid[2])
    expect(kelvinRgb(1200)).toEqual([255, 86, 0])
    expect(warmthColor(night({ warmth: 100 }))).toBe('rgb(255,86,0)')
  })
  it('dim', () => {
    expect(dimOpacity(night({ dim: 80 }))).toBeCloseTo(0.68)
    expect(dimOpacity(night({ dim: 0 }))).toBe(0)
  })
  it('48 half-hour times', () => {
    const t = timeOptions()
    expect(t.length).toBe(48)
    expect(t[0].value).toBe('00:00')
    expect(t[47].value).toBe('23:30')
  })
})

describe('key bus and mapping', () => {
  it('requestNightToggle reaches listeners until they unsubscribe', () => {
    let n = 0
    const off = onNightToggle(() => { n++ })
    requestNightToggle()
    off()
    requestNightToggle()
    expect(n).toBe(1)
  })
  it('N and the yellow key map to nightlight', async () => {
    vi.stubGlobal('window', {})
    const { actionFor } = await import('./platform')
    const key = (keyCode: number, extra: object = {}) => Object.assign({ keyCode, ctrlKey: false, metaKey: false, altKey: false }, extra) as KeyboardEvent
    expect(actionFor(key(78))).toBe('nightlight')
    expect(actionFor(key(78, { ctrlKey: true }))).toBeNull()
    expect(actionFor(key(405))).toBe('nightlight')
  })
})
