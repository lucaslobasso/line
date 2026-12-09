import type { Book } from '../../api/types'

/** The primary button's label, from the saved progress. */
export function readState(b: Book): { label: string; pct: number; finished: boolean } {
  const p = b.progress
  if (p && p.finished) return { label: 'Read again', pct: 100, finished: true }
  const pct = p ? Math.round(p.percent * 100) : 0
  return { label: p ? 'Continue' : 'Start reading', pct, finished: false }
}

