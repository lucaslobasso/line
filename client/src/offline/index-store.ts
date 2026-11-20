// Bookkeeping for what is available offline: manga chapters (their page images) and books
// (the file, or every page of a CBZ/CBR). The bytes live in Cache Storage ('line-offline');
// this index says which URLs belong to which item, so removing one only drops the URLs no
// other item still uses, and the readers can open an item without the server. Pure logic
// over a tiny key-value interface (localStorage in the app, a Map in tests).

import type { Book, Chapter, Page } from '../api/types'

export interface KV {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
}

export type OfflineKind = 'chapter' | 'book'

export interface OfflineEntry {
  /** 'c:<chapterId>' or 'b:<bookId>'. */
  key: string
  kind: OfflineKind
  title: string
  subtitle?: string
  /** Absolute request URLs stored in the cache for this item. */
  urls: string[]
  bytes: number
  /** Download time (ms). */
  at: number
  // chapter: enough to open the reader without Suwayomi
  seriesId?: number
  seriesTitle?: string
  chapter?: Chapter
  pages?: Page[]
  // book: enough to open the reader without the Line server
  book?: Book
}

export function chapterKey(chapterId: number): string {
  return 'c:' + chapterId
}

export function bookKey(bookId: string): string {
  return 'b:' + bookId
}

const INDEX_KEY = 'offline.index'

export class OfflineIndex {
  private map: { [key: string]: OfflineEntry } = {}

  constructor(private readonly kv: KV, private readonly storeKey: string = INDEX_KEY) {
    this.load()
  }

  private load(): void {
    try {
      const raw = this.kv.get(this.storeKey)
      const list = raw ? (JSON.parse(raw) as OfflineEntry[]) : []
      this.map = {}
      list.forEach((e) => { if (e && e.key) this.map[e.key] = e })
    } catch (e) {
      this.map = {}
    }
  }

  private save(): void {
    this.kv.set(this.storeKey, JSON.stringify(this.list()))
  }

  /** Newest download first. */
  list(): OfflineEntry[] {
    return Object.keys(this.map).map((k) => this.map[k]).sort((a, b) => b.at - a.at)
  }

  get(key: string): OfflineEntry | null {
    return this.map[key] || null
  }

  has(key: string): boolean {
    return !!this.map[key]
  }

  put(entry: OfflineEntry): void {
    this.map[entry.key] = entry
    this.save()
  }

  /**
   * Forgets an item and returns it with `orphans`: its URLs that no remaining item uses
   * (the ones to delete from the cache). Null when it was not there.
   */
  remove(key: string): { entry: OfflineEntry; orphans: string[] } | null {
    const entry = this.map[key]
    if (!entry) return null
    delete this.map[key]
    const used: { [u: string]: true } = {}
    this.list().forEach((e) => e.urls.forEach((u) => { used[u] = true }))
    this.save()
    return { entry, orphans: entry.urls.filter((u) => !used[u]) }
  }

  totalBytes(): number {
    return this.list().reduce((n, e) => n + e.bytes, 0)
  }

  chapters(): OfflineEntry[] {
    return this.list().filter((e) => e.kind === 'chapter')
  }

  books(): OfflineEntry[] {
    return this.list().filter((e) => e.kind === 'book')
  }

  /** Downloaded chapters of one series, in reading order (the offline chapter list). */
  chaptersOf(seriesId: number): Chapter[] {
    return this.chapters()
      .filter((e) => e.seriesId === seriesId && e.chapter)
      .map((e) => e.chapter as Chapter)
      .sort((a, b) => a.sourceOrder - b.sourceOrder)
  }
}

/** The next `n` unread chapters in reading order that are not offline yet. */
export function nextUnread(chapters: Chapter[], index: { has(key: string): boolean }, n: number): Chapter[] {
  return chapters
    .slice()
    .sort((a, b) => a.sourceOrder - b.sourceOrder)
    .filter((c) => !c.isRead && !index.has(chapterKey(c.id)))
    .slice(0, Math.max(0, n))
}

/** "12.3 MB" style size. */
export function formatBytes(n: number): string {
  if (n < 1024) return n + ' B'
  if (n < 1048576) return (n / 1024).toFixed(0) + ' KB'
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB'
  return (n / 1073741824).toFixed(2) + ' GB'
}
