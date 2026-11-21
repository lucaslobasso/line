// Category ordering for Settings > Categories (tested in categories.test.ts).

import type { Category } from '../api/types'

/** The user categories (not Default), in order. */
export function userCategories(cats: Category[]): Category[] {
  return cats.filter((c) => !c.isDefault).sort((a, b) => a.order - b.order)
}

/** The 1-based position for moving a category by `delta` places, or null at the ends. */
export function movedPosition(user: Category[], id: number, delta: number): number | null {
  const i = user.findIndex((c) => c.id === id)
  if (i < 0) return null
  const to = i + delta
  if (to < 0 || to >= user.length) return null
  return to + 1
}

/** Empty when the name is usable: not blank, not "Default", not another category's. */
export function nameProblem(user: Category[], name: string, selfId?: number): string {
  const n = name.trim()
  if (!n) return 'Enter a name'
  const lower = n.toLowerCase()
  if (lower === 'default') return 'Default is reserved'
  if (user.some((c) => c.id !== selfId && c.name.trim().toLowerCase() === lower)) return 'That name is taken'
  return ''
}
