import { describe, expect, it } from 'vitest'
import { shouldApply, toggleTarget } from './fullscreen-toggle'
import { DEFAULT_LOOK, effectiveLook, sanitizeLook, sanitizeOverride } from './reader-prefs'

describe('fullscreen toggle', () => {
  it('flips what is on screen, not the saved pref', () => {
    expect(toggleTarget(false)).toBe(true)
    expect(toggleTarget(true)).toBe(false)
  })
  it('applies a wish once, again only when it changes', () => {
    expect(shouldApply(null, false)).toBe(true)
    expect(shouldApply(true, true)).toBe(false)
    expect(shouldApply(true, false)).toBe(true)
  })
})

describe('fullscreen pref', () => {
  it('defaults to off', () => expect(DEFAULT_LOOK.fullscreen).toBe(false))
  it('sanitizes to a boolean', () => {
    expect(sanitizeLook({ fullscreen: true }).fullscreen).toBe(true)
    expect(sanitizeLook({ fullscreen: 'yes' }).fullscreen).toBe(false)
    expect(sanitizeLook({}).fullscreen).toBe(false)
  })
  it('can be overridden per series', () => {
    const o = sanitizeOverride({ fullscreen: true, bogus: 1 })
    expect(o).toEqual({ fullscreen: true })
    expect(effectiveLook(DEFAULT_LOOK, o).fullscreen).toBe(true)
  })
})
