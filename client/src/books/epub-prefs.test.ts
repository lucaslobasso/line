import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EPUB_PREFS, FONT_MAX, FONT_MIN, READING_FONT, THEMES, clampFont, cycle, epubRules, percentFromLocation, sanitizeEpubPrefs, stepFont,
} from './epub-prefs'

describe('epub prefs', () => {
  it('steps and clamps the font size', () => {
    expect(stepFont(110, 1)).toBe(120)
    expect(stepFont(FONT_MAX, 1)).toBe(FONT_MAX)
    expect(stepFont(FONT_MIN, -1)).toBe(FONT_MIN)
    expect(clampFont(5)).toBe(FONT_MIN)
  })

  it('cycles through a list and wraps', () => {
    expect(cycle(THEMES, 'dark')).toBe('sepia')
    expect(cycle(THEMES, 'light')).toBe('dark')
  })

  it('repairs invalid saved preferences', () => {
    const p = sanitizeEpubPrefs({ fontSize: 9999, theme: 'neon' as never, margin: 'huge' as never, lineHeight: 0 })
    expect(p.fontSize).toBe(FONT_MAX)
    expect(p.theme).toBe(DEFAULT_EPUB_PREFS.theme)
    expect(p.margin).toBe(DEFAULT_EPUB_PREFS.margin)
    expect(p.lineHeight).toBe(DEFAULT_EPUB_PREFS.lineHeight)
    expect(sanitizeEpubPrefs(null)).toEqual(DEFAULT_EPUB_PREFS)
  })

  it('builds rules from the theme, margin and line height', () => {
    const r = epubRules({ fontSize: 100, theme: 'sepia', margin: 'wide', lineHeight: 1.7 })
    expect(r.body['padding-left']).toBe('96px !important')
    expect(r.body['line-height']).toBe('1.7 !important')
    expect(r.body.background).toContain('#f1e6cf')
  })

  it('sets book text in the reading serif, never the UI font', () => {
    const r = epubRules(DEFAULT_EPUB_PREFS)
    expect(r.body['font-family']).toBe(READING_FONT)
    expect(READING_FONT).toMatch(/serif$/)
    expect(READING_FONT).not.toMatch(/Fira/)
  })


  it('turns a location index into a percent', () => {
    expect(percentFromLocation(0, 101)).toBe(0)
    expect(percentFromLocation(50, 101)).toBe(0.5)
    expect(percentFromLocation(100, 101)).toBe(1)
    expect(percentFromLocation(null, 101)).toBe(0)
    expect(percentFromLocation(3, 0)).toBe(0)
  })
})
