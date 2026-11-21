import { describe, expect, it } from 'vitest'
import type { Category } from '../api/types'
import { movedPosition, nameProblem, userCategories } from './categories'

const cats: Category[] = [
  { id: 0, name: 'Default', order: 0, isDefault: true },
  { id: 5, name: 'B', order: 2, isDefault: false },
  { id: 4, name: 'A', order: 1, isDefault: false },
  { id: 6, name: 'C', order: 3, isDefault: false },
]

describe('categories', () => {
  const user = userCategories(cats)
  it('orders user categories without Default', () => {
    expect(user.map((c) => c.id)).toEqual([4, 5, 6])
  })
  it('gives the 1-based target position', () => {
    expect(movedPosition(user, 5, -1)).toBe(1)
    expect(movedPosition(user, 5, 1)).toBe(3)
    expect(movedPosition(user, 4, -1)).toBeNull()
    expect(movedPosition(user, 6, 1)).toBeNull()
    expect(movedPosition(user, 99, 1)).toBeNull()
  })
  it('validates names', () => {
    expect(nameProblem(user, '  ')).not.toBe('')
    expect(nameProblem(user, 'default')).not.toBe('')
    expect(nameProblem(user, 'a')).not.toBe('')
    expect(nameProblem(user, 'a', 4)).toBe('')
    expect(nameProblem(user, 'New')).toBe('')
  })
})
