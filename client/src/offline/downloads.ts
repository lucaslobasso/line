// "Download for offline": manga chapters (every page image) and books (the file, or every page
// of a CBZ/CBR) go into Cache Storage ('line-offline'). The service worker (public/sw.js)
// answers those URLs from the cache first. offlineIndex (sync.ts) remembers what is there.

import type { CompanionApi } from '../api/companion'
import type { Book, Chapter, MangaApi, Series } from '../api/types'
import { bookKey, chapterKey } from './index-store'
import type { OfflineEntry } from './index-store'
import { offlineIndex } from './sync'

export const OFFLINE_CACHE = 'line-offline'
const PARALLEL = 3

export interface DownloadJob {
  key: string
  title: string
  done: number
  total: number
  error?: string
}

type Listener = () => void

const jobs: DownloadJob[] = []
const listeners: Listener[] = []
const cancelled: { [key: string]: true } = {}

function emit(): void {
  listeners.slice().forEach((l) => l())
}

/** Re-renders when a download starts, advances, ends or an item is removed. */
export function subscribeDownloads(fn: Listener): () => void {
  listeners.push(fn)
  return () => {
    const i = listeners.indexOf(fn)
    if (i >= 0) listeners.splice(i, 1)
  }
}

export function activeJobs(): DownloadJob[] {
  return jobs.slice()
}

export function offlineSupported(): boolean {
  return typeof caches !== 'undefined' && !!caches.open
}

function absolute(url: string): string {
  try {
    return new URL(url, document.baseURI).href
  } catch (e) {
    return url
  }
}

function askPersistence(): void {
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then(undefined, () => undefined)
  } catch (e) {
    // best effort
  }
}

/** Fetches every url into the cache, a few at a time. Resolves with the bytes stored. */
function fetchAll(job: DownloadJob, urls: string[]): Promise<number> {
  return caches.open(OFFLINE_CACHE).then((cache) => {
    let next = 0
    let bytes = 0
    let failed: Error | null = null
    const worker = (): Promise<void> => {
      if (failed || cancelled[job.key] || next >= urls.length) return Promise.resolve()
      const url = urls[next++]
      return fetch(url).then((res) => {
        if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url)
        const len = Number(res.headers.get('content-length')) || 0
        return cache.put(url, res).then(() => {
          if (len) return len
          return cache.match(url).then((r) => (r ? r.blob().then((b) => b.size) : 0))
        })
      }).then((n) => {
        bytes += n
        job.done++
        emit()
      }, (e) => {
        failed = e instanceof Error ? e : new Error(String(e))
      }).then(worker)
    }
    const lanes: Promise<void>[] = []
    for (let i = 0; i < Math.min(PARALLEL, urls.length); i++) lanes.push(worker())
    return Promise.all(lanes).then(() => {
      if (failed) throw failed
      if (cancelled[job.key]) throw new Error('Cancelled')
      return bytes
    })
  })
}

function run(job: DownloadJob, urls: string[], make: (bytes: number) => OfflineEntry): Promise<void> {
  jobs.push(job)
  delete cancelled[job.key]
  askPersistence()
  emit()
  const finish = () => {
    const i = jobs.indexOf(job)
    if (i >= 0) jobs.splice(i, 1)
    delete cancelled[job.key]
    emit()
  }
  return fetchAll(job, urls).then(
    (bytes) => {
      offlineIndex.put(make(bytes))
      finish()
    },
    (e) => {
      // Do not keep a half-downloaded item: drop what was fetched for it.
      removeUrls(urls.filter((u) => !isUsedElsewhere(u, job.key)))
      finish()
      throw e
    },
  )
}

function isUsedElsewhere(url: string, key: string): boolean {
  return offlineIndex.list().some((e) => e.key !== key && e.urls.indexOf(url) >= 0)
}

function removeUrls(urls: string[]): Promise<void> {
  if (!offlineSupported() || !urls.length) return Promise.resolve()
  return caches.open(OFFLINE_CACHE).then((c) => Promise.all(urls.map((u) => c.delete(u))).then(() => undefined))
}

export function isDownloading(key: string): boolean {
  return jobs.some((j) => j.key === key)
}

export function cancelDownload(key: string): void {
  cancelled[key] = true
}

/** Stores a chapter's page images (resolving the page list through Suwayomi first). */
export function downloadChapter(manga: MangaApi, series: Pick<Series, 'id' | 'title'>, chapter: Chapter): Promise<void> {
  const key = chapterKey(chapter.id)
  if (isDownloading(key)) return Promise.resolve()
  const label = chapter.name || 'Chapter ' + chapter.number
  const job: DownloadJob = { key, title: series.title + ' · ' + label, done: 0, total: 0 }
  jobs.push(job)
  emit()
  return manga.pages(chapter.id).then((pages) => {
    const i = jobs.indexOf(job)
    if (i >= 0) jobs.splice(i, 1)
    job.total = pages.length
    const urls = pages.map((p) => absolute(manga.imageUrl(p.path)))
    return run(job, urls, (bytes) => ({
      key, kind: 'chapter', title: series.title, subtitle: label, urls, bytes, at: Date.now(),
      seriesId: series.id, seriesTitle: series.title, chapter, pages,
    }))
  }, (e) => {
    const i = jobs.indexOf(job)
    if (i >= 0) jobs.splice(i, 1)
    emit()
    throw e
  })
}

/** Stores a book: the whole file (PDF/EPUB) or every page image (CBZ/CBR), plus its cover. */
export function downloadBook(companion: CompanionApi, book: Book): Promise<void> {
  const key = bookKey(book.id)
  if (isDownloading(key)) return Promise.resolve()
  const urls: string[] = []
  const comic = book.format === 'cbz' || book.format === 'cbr'
  const start: Promise<string[]> = comic
    ? companion.bookPages(book.id).then((r) => r.pages.map((p) => absolute(companion.bookPageUrl(book.id, p.index))))
    : Promise.resolve([absolute(companion.bookFileUrl(book.id))])
  jobs.push({ key, title: book.title, done: 0, total: 0 })
  emit()
  return start.then((files) => {
    const pending = jobs.filter((j) => j.key === key)
    pending.forEach((j) => jobs.splice(jobs.indexOf(j), 1))
    files.forEach((u) => urls.push(u))
    if (book.hasCover) urls.push(absolute(companion.bookCoverUrl(book.id)))
    const job: DownloadJob = { key, title: book.title, done: 0, total: urls.length }
    return run(job, urls, (bytes) => ({
      key, kind: 'book', title: book.title, subtitle: book.format.toUpperCase(), urls, bytes, at: Date.now(), book,
    }))
  }, (e) => {
    jobs.filter((j) => j.key === key).forEach((j) => jobs.splice(jobs.indexOf(j), 1))
    emit()
    throw e
  })
}

/** Deletes an offline item and the cached files nothing else needs. */
export function removeOffline(key: string): Promise<void> {
  const r = offlineIndex.remove(key)
  emit()
  return r ? removeUrls(r.orphans) : Promise.resolve()
}

export function removeAllOffline(): Promise<void> {
  const keys = offlineIndex.list().map((e) => e.key)
  return keys.reduce((p, k) => p.then(() => removeOffline(k)), Promise.resolve())
}
