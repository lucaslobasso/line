import { describe, expect, it } from 'vitest'
import type { Category, Series } from '../api/types'
import { DEFAULT_LIBRARY_VIEW } from '../store'
import { applyView, inCategory, libraryTabs } from './library-view'

function series(id: number, title: string, extra: Partial<Series> = {}): Series {
  return Object.assign({
    id, sourceId: '1', title, coverPath: '', inLibrary: true, initialized: true, genres: [], status: 'unknown',
    unreadCount: 0, downloadCount: 0, bookmarkCount: 0, categoryIds: [], inLibraryAt: 0, lastReadAt: 0, latestUploadAt: 0,
  }, extra) as Series
}

const def: Category = { id: 0, name: 'Default', order: 0, isDefault: true }
const reading: Category = { id: 2, name: 'Reading', order: 1, isDefault: false }
const later: Category = { id: 3, name: 'Later', order: 2, isDefault: false }

describe('libraryTabs', () => {
  it('shows only Default without user categories', () => {
    expect(libraryTabs([def], [])).toEqual([def])
    expect(libraryTabs([], [])[0].isDefault).toBe(true)
  })
  it('hides Default when every series has a category', () => {
    expect(libraryTabs([later, def, reading], [series(1, 'a', { categoryIds: [2] })])).toEqual([reading, later])
  })
  it('keeps Default first when some series have none', () => {
    expect(libraryTabs([later, def, reading], [series(1, 'a')])).toEqual([def, reading, later])
  })
  it('places series by category', () => {
    expect(inCategory(series(1, 'a'), def)).toBe(true)
    expect(inCategory(series(1, 'a', { categoryIds: [2] }), def)).toBe(false)
    expect(inCategory(series(1, 'a', { categoryIds: [2] }), reading)).toBe(true)
  })
})

describe('applyView', () => {
  const list = [
    series(1, 'Berserk', { unreadCount: 5, lastReadAt: 100 }),
    series(2, 'Akira', { unreadCount: 0, lastReadAt: 300, downloadCount: 2 }),
    series(3, 'Claymore', { unreadCount: 9, lastReadAt: 200 }),
  ]
  const titles = (s: Series[]) => s.map((x) => x.title)

  it('sorts by title, both ways', () => {
    expect(titles(applyView(list, DEFAULT_LIBRARY_VIEW))).toEqual(['Akira', 'Berserk', 'Claymore'])
    expect(titles(applyView(list, Object.assign({}, DEFAULT_LIBRARY_VIEW, { desc: true })))).toEqual(['Claymore', 'Berserk', 'Akira'])
  })
  it('number sorts start with the biggest', () => {
    expect(titles(applyView(list, Object.assign({}, DEFAULT_LIBRARY_VIEW, { sort: 'unread' })))).toEqual(['Claymore', 'Berserk', 'Akira'])
    expect(titles(applyView(list, Object.assign({}, DEFAULT_LIBRARY_VIEW, { sort: 'lastRead' })))).toEqual(['Akira', 'Claymore', 'Berserk'])
  })
  it('filters unread, downloaded and by text', () => {
    expect(titles(applyView(list, Object.assign({}, DEFAULT_LIBRARY_VIEW, { unreadOnly: true })))).toEqual(['Berserk', 'Claymore'])
    expect(titles(applyView(list, Object.assign({}, DEFAULT_LIBRARY_VIEW, { downloadedOnly: true })))).toEqual(['Akira'])
    expect(titles(applyView(list, DEFAULT_LIBRARY_VIEW, 'clay'))).toEqual(['Claymore'])
  })
})
