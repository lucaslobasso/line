// Progress writes that survive a dropped connection: try the server, and when it cannot be
// reached keep the write in a queue (localStorage) and replay it when the browser is online.

import { CompanionApi, LineApiError } from '../api/companion'
import { GraphQLError } from '../api/suwayomi'
import type { MangaApi } from '../api/types'
import { OfflineIndex } from './index-store'
import type { KV } from './index-store'
import { MemoryKV, ProgressQueue } from './queue'
import type { QueuedProgress } from './queue'

const PREFIX = 'line.'

function localKV(): KV {
  try {
    const probe = '__line_probe'
    localStorage.setItem(PREFIX + probe, '1')
    localStorage.removeItem(PREFIX + probe)
  } catch (e) {
    return new MemoryKV()
  }
  return {
    get: (k) => { try { return localStorage.getItem(PREFIX + k) } catch (e) { return null } },
    set: (k, v) => { try { localStorage.setItem(PREFIX + k, v) } catch (e) { /* full */ } },
    remove: (k) => { try { localStorage.removeItem(PREFIX + k) } catch (e) { /* ignore */ } },
  }
}

const kv = localKV()
export const offlineIndex = new OfflineIndex(kv)
export const progressQueue = new ProgressQueue(kv)

/** The request never reached the server (offline, server down), as opposed to being refused. */
export function isNetworkError(e: unknown): boolean {
  if (e instanceof LineApiError) return e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504
  if (e instanceof GraphQLError) return /reach/i.test(e.message)
  return false
}

type ChapterManga = Pick<MangaApi, 'updateChapters'>

/** Sends a chapter's progress; queues it when the network is down (resolves either way). */
export function sendChapterProgress(manga: ChapterManga, chapterId: number, patch: { lastPageRead: number; isRead: boolean }): Promise<void> {
  return manga.updateChapters([chapterId], patch).then(undefined, (e) => {
    if (!isNetworkError(e)) throw e
    progressQueue.enqueue({ kind: 'chapter', id: chapterId, lastPageRead: patch.lastPageRead, isRead: patch.isRead })
  })
}

/** Sends a book's progress; queues it when the network is down (resolves either way). */
export function sendBookProgress(companion: CompanionApi, bookId: string, p: { locator: string; percent: number; finished: boolean }): Promise<void> {
  return companion.putProgress(bookId, p).then(() => undefined, (e) => {
    if (!isNetworkError(e)) throw e
    progressQueue.enqueue({ kind: 'book', id: bookId, profile: companion.profileId, locator: p.locator, percent: p.percent, finished: p.finished })
  })
}

function sendQueued(manga: ChapterManga, companion: CompanionApi, item: QueuedProgress): Promise<unknown> {
  if (item.kind === 'chapter') return manga.updateChapters([item.id], { lastPageRead: item.lastPageRead, isRead: item.isRead })
  const api = new CompanionApi(companion.base, item.profile)
  return api.putProgress(item.id, { locator: item.locator, percent: item.percent, finished: item.finished })
}

/** Replays queued progress; call on startup and whenever the browser comes back online. */
export function replayProgress(manga: ChapterManga, companion: CompanionApi): Promise<number> {
  if (!progressQueue.size()) return Promise.resolve(0)
  return progressQueue.replay((item) => sendQueued(manga, companion, item), isNetworkError).then((r) => r.sent)
}
