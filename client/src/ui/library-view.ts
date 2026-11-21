// Library tabs, filters and sorting, as pure functions (tested in library-view.test.ts).

import type { Category, Series } from '../api/types'
import type { LibraryView } from '../store'

/** The tabs: user categories in order; "Default" only when some series have no category. */
export function libraryTabs(categories: Category[], series: Series[]): Category[] {
  const sorted = categories.slice().sort((a, b) => a.order - b.order)
  const anyUncategorized = series.some((s) => !s.categoryIds.length)
  const user = sorted.filter((c) => !c.isDefault)
  const def = sorted.filter((c) => c.isDefault)
  if (!user.length) return def.length ? def : [{ id: 0, name: 'Default', order: 0, isDefault: true }]
  return (anyUncategorized ? def : []).concat(user)
}

export function inCategory(s: Series, c: Category): boolean {
  if (c.isDefault) return !s.categoryIds.length || s.categoryIds.indexOf(c.id) >= 0
  return s.categoryIds.indexOf(c.id) >= 0
}

function compare(a: Series, b: Series, view: LibraryView): number {
  let d = 0
  switch (view.sort) {
    case 'unread': d = a.unreadCount - b.unreadCount; break
    case 'lastRead': d = a.lastReadAt - b.lastReadAt; break
    case 'added': d = a.inLibraryAt - b.inLibraryAt; break
    case 'latest': d = a.latestUploadAt - b.latestUploadAt; break
    default: d = 0
  }
  // Number sorts read naturally biggest/newest first; `desc` flips that (and A–Z to Z–A).
  if (view.sort !== 'title') d = -d
  if (d === 0) d = a.title.localeCompare(b.title)
  return view.desc ? -d : d
}

export type FilterKey = 'unreadOnly' | 'startedOnly' | 'completedOnly' | 'bookmarkedOnly' | 'downloadedOnly'

export const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'unreadOnly', label: 'Unread' },
  { key: 'startedOnly', label: 'Started' },
  { key: 'completedOnly', label: 'Completed' },
  { key: 'bookmarkedOnly', label: 'Bookmarked' },
  { key: 'downloadedOnly', label: 'Downloaded' },
]

/** How many filters are on (the badge on the filter button). */
export function activeFilterCount(view: LibraryView): number {
  return FILTERS.filter((f) => view[f.key]).length
}

export function matchesFilters(s: Series, view: LibraryView): boolean {
  return (!view.unreadOnly || s.unreadCount > 0) &&
    (!view.startedOnly || s.lastReadAt > 0) &&
    (!view.completedOnly || s.status === 'completed' || s.status === 'finished') &&
    (!view.bookmarkedOnly || s.bookmarkCount > 0) &&
    (!view.downloadedOnly || s.downloadCount > 0)
}

/** Series with a chapter read and some left: the ones a "continue" button makes sense for. */
export function canContinue(s: Series): boolean {
  return s.lastReadAt > 0 && s.unreadCount > 0
}

export function applyView(series: Series[], view: LibraryView, query = ''): Series[] {
  const q = query.trim().toLowerCase()
  return series
    .filter((s) => matchesFilters(s, view) && (!q || s.title.toLowerCase().indexOf(q) >= 0))
    .sort((a, b) => compare(a, b, view))
}

export const SORT_LABEL: { [k in LibraryView['sort']]: string } = {
  title: 'Title',
  unread: 'Unread count',
  lastRead: 'Last read',
  added: 'Date added',
  latest: 'Latest chapter',
}
