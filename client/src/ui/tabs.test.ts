import { describe, expect, it } from 'vitest'
import { barOrder, navItems, startTab } from './tabs'

describe('startTab', () => {
  it('opens the tab a PWA shortcut names', () => {
    expect(startTab('?tab=manga')).toEqual({ tab: 'manga' })
    expect(startTab('?x=1&tab=search')).toEqual({ tab: 'search' })
  })
  it('maps the tab names before 0.3.2', () => {
    expect(startTab('?tab=updates')).toEqual({ tab: 'manga', open: 'updates' })
    expect(startTab('?tab=history')).toEqual({ tab: 'manga', open: 'history' })
    expect(startTab('?tab=library')).toEqual({ tab: 'manga' })
    expect(startTab('?tab=browse')).toEqual({ tab: 'search' })
    expect(startTab('?tab=more')).toEqual({ tab: 'settings' })
  })
  it('falls back to Home for nothing or an unknown tab', () => {
    expect(startTab('')).toEqual({ tab: 'home' })
    expect(startTab('?tab=nope')).toEqual({ tab: 'home' })
  })
})

describe('navItems', () => {
  it('lists Search first, Home, Manga, Books; Settings is the footer', () => {
    const n = navItems(3, true)
    expect(n.items.map((i) => i.id)).toEqual(['search', 'home', 'manga', 'books'])
    expect(n.items.map((i) => i.label)).toEqual(['Search', 'Home', 'Manga', 'Books'])
    expect(n.foot.map((i) => i.label)).toEqual(['Settings'])
    expect(n.items[2].badge).toBe(3)
  })
  it('hides Books while books are off', () => {
    expect(navItems(0, false).items.filter((i) => !i.hidden).map((i) => i.id)).toEqual(['search', 'home', 'manga'])
  })
})

describe('barOrder', () => {
  it('puts Search in the middle slot of the phone bar', () => {
    expect(barOrder(navItems(0, true))).toEqual(['home', 'manga', 'search', 'books', 'settings'])
    expect(barOrder(navItems(0, false))).toEqual(['home', 'manga', 'search', 'settings'])
  })
})
