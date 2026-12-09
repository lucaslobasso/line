import { describe, expect, it } from 'vitest'
import type { Book } from '../../api/types'
import { readState } from './book-detail-state'

const base: Book = { id: 'b', title: 'T', format: 'epub', folder: '', sizeBytes: 1, addedAt: '', pageCount: null, hasCover: false, progress: null }
describe('readState', () => {
  it('starts, continues and re-reads', () => {
    expect(readState(base)).toEqual({ label: 'Start reading', pct: 0, finished: false })
    expect(readState({ ...base, progress: { locator: '3', percent: 0.426, updatedAt: '', finished: false } })).toEqual({ label: 'Continue', pct: 43, finished: false })
    expect(readState({ ...base, progress: { locator: '9', percent: 1, updatedAt: '', finished: true } }).label).toBe('Read again')
  })
})
