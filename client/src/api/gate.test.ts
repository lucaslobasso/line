import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CompanionApi } from './companion'
import { SuwayomiApi } from './suwayomi'
import { gateInit, media, setMediaToken } from './gate'

/* eslint-disable @typescript-eslint/no-explicit-any */
let w: any

beforeEach(() => {
  w = {}
  vi.stubGlobal('window', w)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setMediaToken(null)
})

describe('PIN gate in the API layer', () => {
  it('web: no header, cookie credentials, media URLs unchanged (offline cache keys stay exact)', () => {
    expect(gateInit()).toEqual({ headers: {}, credentials: 'include' })
    expect(media('/api/books/a/file')).toBe('/api/books/a/file')
    expect(new CompanionApi('').bookPageUrl('a', 3)).toBe('/api/books/a/pages/3')
    expect(new SuwayomiApi('').imageUrl('/api/v1/manga/1/thumbnail')).toBe('/suwayomi/api/v1/manga/1/thumbnail')
  })

  it('installed TV: device header, omitted credentials, token on companion and Suwayomi media URLs', () => {
    w.__TRANSIT_DEVICE__ = 'k'
    expect(gateInit()).toEqual({ headers: { 'X-Transit-Device': 'k' }, credentials: 'omit' })
    setMediaToken('t/1')
    expect(new CompanionApi('http://s:7337').bookFileUrl('a')).toBe('http://s:7337/api/books/a/file?tt=t%2F1')
    expect(new CompanionApi('http://s:7337').bookPageUrl('a', 2, 800)).toBe('http://s:7337/api/books/a/pages/2?maxWidth=800&tt=t%2F1')
    expect(new SuwayomiApi('http://s:7337').imageUrl('/api/v1/manga/1/thumbnail')).toBe('http://s:7337/suwayomi/api/v1/manga/1/thumbnail?tt=t%2F1')
    expect(new SuwayomiApi('http://s:7337', true).imageUrl('/api/v1/manga/1/thumbnail', 300)).toBe('http://s:7337/api/img?u=%2Fapi%2Fv1%2Fmanga%2F1%2Fthumbnail&w=300&tt=t%2F1')
  })
})
