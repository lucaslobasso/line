// Where a reader's title button goes: the detail page of what is being read. Pure so it is tested.

import type { Nav, Route } from './app'

/** Same detail page (the series of a manga chapter, or the book's own page)? */
export function sameDetail(a: Route | null, b: Route): boolean {
  if (!a) return false
  if (a.name === 'series' && b.name === 'series') return a.id === b.id
  if (a.name === 'bookDetail' && b.name === 'bookDetail') return a.id === b.id
  return false
}

/**
 * `back`: the detail page is right under the reader, so pop to it (no duplicate, Back never loops).
 * `replace`: swap the reader for the detail page; Back then returns to whatever opened the reader.
 */
export function detailMove(below: Route | null, target: Route): 'back' | 'replace' {
  return sameDetail(below, target) ? 'back' : 'replace'
}

/** Leaves a reader for its detail page. Callers flush reading progress first. */
export function openDetail(nav: Nav, target: Route): void {
  if (detailMove(nav.below(), target) === 'back') nav.back()
  else nav.replace(target)
}
