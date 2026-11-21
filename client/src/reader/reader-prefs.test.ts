import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LOOK, brightnessToStep, clampBrightness, dimOpacity, effectiveLook, invertTap, resolveBackground,
  sanitizeLook, sanitizeOverride, scrollsSideways, stepToBrightness,
} from './reader-prefs'

describe('sanitizeLook', () => {
  it('returns defaults for junk', () => {
    expect(sanitizeLook(null)).toEqual(DEFAULT_LOOK)
    expect(sanitizeLook('x')).toEqual(DEFAULT_LOOK)
    expect(sanitizeLook({ fit: 'bogus', brightness: 'a', preload: 99 })).toEqual(DEFAULT_LOOK)
  })
  it('keeps valid values and clamps brightness', () => {
    const l = sanitizeLook({ fit: 'height', brightness: 5, background: 'auto', invertTaps: true, preload: 6 })
    expect(l.fit).toBe('height')
    expect(l.brightness).toBe(20)
    expect(l.background).toBe('auto')
    expect(l.invertTaps).toBe(true)
    expect(l.preload).toBe(6)
  })
  it('stays compatible with old stored prefs (fit screen/width)', () => {
    expect(sanitizeLook({ fit: 'width', pageNumber: false }).fit).toBe('width')
    expect(sanitizeLook({ fit: 'width', pageNumber: false }).pageNumber).toBe(false)
  })
})

describe('series override', () => {
  it('keeps only valid keys', () => {
    expect(sanitizeOverride({ fit: 'width', background: 'pink' })).toEqual({ fit: 'width' })
    expect(sanitizeOverride({})).toBeNull()
    expect(sanitizeOverride(3)).toBeNull()
  })
  it('layers over the global settings', () => {
    const g = Object.assign({}, DEFAULT_LOOK, { brightness: 80 })
    expect(effectiveLook(g, null)).toBe(g)
    const e = effectiveLook(g, { fit: 'width' })
    expect(e.fit).toBe('width')
    expect(e.brightness).toBe(80)
  })
})

describe('brightness', () => {
  it('maps slider steps both ways', () => {
    expect(stepToBrightness(0)).toBe(20)
    expect(stepToBrightness(16)).toBe(100)
    expect(brightnessToStep(60)).toBe(8)
    expect(clampBrightness(150)).toBe(100)
  })
  it('dims with overlay opacity', () => {
    expect(dimOpacity(100)).toBe(0)
    expect(dimOpacity(20)).toBeCloseTo(0.8)
  })
})

describe('helpers', () => {
  it('inverts only the previous / next zones', () => {
    expect(invertTap('next', true)).toBe('prev')
    expect(invertTap('prev', true)).toBe('next')
    expect(invertTap('menu', true)).toBe('menu')
    expect(invertTap('next', false)).toBe('next')
  })
  it('resolves auto background', () => {
    expect(resolveBackground('gray', false)).toBe('gray')
    expect(resolveBackground('auto', true)).toBe('black')
    expect(resolveBackground('auto', false)).toBe('white')
    expect(resolveBackground('auto', null)).toBe('black')
  })
  it('knows the sideways-scrolling fits', () => {
    expect(scrollsSideways('height')).toBe(true)
    expect(scrollsSideways('original')).toBe(true)
    expect(scrollsSideways('screen')).toBe(false)
  })
})
