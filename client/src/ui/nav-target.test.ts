import { describe, expect, it } from 'vitest'
import { detailMove, sameDetail } from './nav-target'

describe('nav target', () => {
  it('pops to a detail page that is right under the reader', () => {
    expect(detailMove({ name: 'series', id: 4 }, { name: 'series', id: 4 })).toBe('back')
    expect(detailMove({ name: 'bookDetail', id: 'b1' }, { name: 'bookDetail', id: 'b1' })).toBe('back')
  })
  it('replaces the reader otherwise', () => {
    expect(detailMove({ name: 'series', id: 4 }, { name: 'series', id: 5 })).toBe('replace')
    expect(detailMove({ name: 'tabs', tab: 'home' }, { name: 'series', id: 4 })).toBe('replace')
    expect(detailMove({ name: 'history' }, { name: 'bookDetail', id: 'b1' })).toBe('replace')
    expect(detailMove(null, { name: 'bookDetail', id: 'b1' })).toBe('replace')
  })
  it('never mixes series and book ids', () => {
    expect(sameDetail({ name: 'bookDetail', id: '4' }, { name: 'series', id: 4 })).toBe(false)
  })
})
