import { describe, expect, it } from 'vitest'
import { startTab } from './tabs'

describe('startTab', () => {
  it('opens the tab a PWA shortcut names', () => {
    expect(startTab('?tab=updates')).toBe('updates')
    expect(startTab('?x=1&tab=browse')).toBe('browse')
  })
  it('falls back to Library for nothing or an unknown tab', () => {
    expect(startTab('')).toBe('library')
    expect(startTab('?tab=nope')).toBe('library')
  })
})
