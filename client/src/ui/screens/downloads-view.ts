// Pure helpers of the Downloads screen (the server's download queue).

import type { DownloadItem, DownloadStatus } from '../../api/types'

export interface QueueSummary {
  /** Waiting or downloading. */
  pending: number
  downloading: number
  failed: number
  finished: number
}

export function summarize(items: DownloadItem[]): QueueSummary {
  const s: QueueSummary = { pending: 0, downloading: 0, failed: 0, finished: 0 }
  for (const it of items) {
    if (it.state === 'error') s.failed++
    else if (it.state === 'finished') s.finished++
    else {
      s.pending++
      if (it.state === 'downloading') s.downloading++
    }
  }
  return s
}

/** "Downloading 45%", "Waiting", "Failed (3 tries)", "Done". */
export function stateText(it: DownloadItem, running: boolean): string {
  switch (it.state) {
    case 'downloading': return 'Downloading ' + Math.round(it.progress * 100) + '%'
    case 'finished': return 'Done'
    case 'error': return 'Failed' + (it.tries > 1 ? ' (' + it.tries + ' tries)' : '')
    default: return running ? 'Waiting' : 'Paused'
  }
}

/** A string that changes when anything the screen draws changes (skips redundant renders). */
export function statusSignature(s: DownloadStatus): string {
  let out = s.running ? 'R' : 'S'
  for (const it of s.items) out += '|' + it.chapterId + ':' + it.state + ':' + Math.round(it.progress * 100) + ':' + it.tries
  return out
}

export function summaryText(sum: QueueSummary, running: boolean): string {
  const parts: string[] = []
  if (sum.pending) parts.push(sum.pending + ' in queue')
  if (sum.failed) parts.push(sum.failed + ' failed')
  if (sum.finished) parts.push(sum.finished + ' done')
  // Suwayomi reports STOPPED when nothing is queued: that is idle, not paused.
  if (!parts.length) return 'Idle'
  return (running || !sum.pending ? '' : 'Paused · ') + parts.join(' · ')
}
