import { describe, expect, it } from 'vitest'
import type { Chapter } from '../api/types'
import { OfflineIndex, bookKey, chapterKey, formatBytes, nextUnread } from './index-store'
import type { OfflineEntry } from './index-store'
import { MemoryKV, ProgressQueue, queueKey } from './queue'
import type { QueuedProgress } from './queue'

function chapter(id: number, order: number, isRead = false): Chapter {
  return { id, sourceOrder: order, isRead, name: 'Ch ' + order, number: order } as unknown as Chapter
}

function entry(key: string, urls: string[], extra: Partial<OfflineEntry> = {}): OfflineEntry {
  return { key, kind: key.charAt(0) === 'c' ? 'chapter' : 'book', title: key, urls, bytes: urls.length * 100, at: 1, ...extra }
}

describe('OfflineIndex', () => {
  it('persists entries through the KV and reloads them', () => {
    const kv = new MemoryKV()
    const a = new OfflineIndex(kv)
    a.put(entry(chapterKey(1), ['/p/1', '/p/2']))
    a.put(entry(bookKey('x'), ['/api/books/x/file']))
    const b = new OfflineIndex(kv)
    expect(b.list().length).toBe(2)
    expect(b.has('c:1')).toBe(true)
    expect(b.has('b:x')).toBe(true)
    expect(b.totalBytes()).toBe(300)
  })

  it('lists newest first and splits chapters from books', () => {
    const idx = new OfflineIndex(new MemoryKV())
    idx.put(entry('c:1', ['a'], { at: 10 }))
    idx.put(entry('b:1', ['b'], { at: 30 }))
    idx.put(entry('c:2', ['c'], { at: 20 }))
    expect(idx.list().map((e) => e.key)).toEqual(['b:1', 'c:2', 'c:1'])
    expect(idx.chapters().length).toBe(2)
    expect(idx.books().length).toBe(1)
  })

  it('remove returns only the urls nobody else uses', () => {
    const idx = new OfflineIndex(new MemoryKV())
    idx.put(entry('c:1', ['u1', 'shared']))
    idx.put(entry('c:2', ['u2', 'shared']))
    const r = idx.remove('c:1')
    expect(r && r.orphans).toEqual(['u1'])
    expect(idx.has('c:1')).toBe(false)
    const r2 = idx.remove('c:2')
    expect(r2 && r2.orphans.sort()).toEqual(['shared', 'u2'])
    expect(idx.remove('c:2')).toBeNull()
  })

  it('survives corrupt storage', () => {
    const kv = new MemoryKV()
    kv.set('offline.index', '{not json')
    expect(new OfflineIndex(kv).list()).toEqual([])
  })

  it('chaptersOf returns the downloaded chapters of a series in reading order', () => {
    const idx = new OfflineIndex(new MemoryKV())
    idx.put(entry('c:5', ['x'], { seriesId: 1, chapter: chapter(5, 2) }))
    idx.put(entry('c:4', ['y'], { seriesId: 1, chapter: chapter(4, 1) }))
    idx.put(entry('c:9', ['z'], { seriesId: 2, chapter: chapter(9, 1) }))
    expect(idx.chaptersOf(1).map((c) => c.id)).toEqual([4, 5])
  })
})

describe('nextUnread', () => {
  it('takes the next N unread chapters not already offline, oldest first', () => {
    const idx = new OfflineIndex(new MemoryKV())
    idx.put(entry('c:3', ['x']))
    const list = [chapter(4, 4), chapter(3, 3), chapter(2, 2, true), chapter(1, 1), chapter(5, 5)]
    expect(nextUnread(list, idx, 2).map((c) => c.id)).toEqual([1, 4])
    expect(nextUnread(list, idx, 0)).toEqual([])
    expect(nextUnread(list, idx, 10).map((c) => c.id)).toEqual([1, 4, 5])
  })
})

describe('formatBytes', () => {
  it('scales units', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2 KB')
    expect(formatBytes(5 * 1048576)).toBe('5.0 MB')
  })
})

describe('ProgressQueue', () => {
  const ch = (id: number, page: number): QueuedProgress => ({ kind: 'chapter', id, lastPageRead: page, isRead: false })
  const bk = (id: string, loc: string): QueuedProgress => ({ kind: 'book', id, profile: 'default', locator: loc, percent: 0.5, finished: false })

  it('keeps the latest write per target and persists it', () => {
    const kv = new MemoryKV()
    const q = new ProgressQueue(kv)
    q.enqueue(ch(1, 3))
    q.enqueue(bk('a', '1'))
    q.enqueue(ch(1, 7))
    expect(q.size()).toBe(2)
    expect((q.pending()[0] as { lastPageRead: number }).lastPageRead).toBe(7)
    expect(new ProgressQueue(kv).size()).toBe(2)
    expect(queueKey(bk('a', 'x'))).toBe('b:default:a')
  })

  it('replays in order and empties the queue', async () => {
    const kv = new MemoryKV()
    const q = new ProgressQueue(kv)
    q.enqueue(ch(1, 3))
    q.enqueue(bk('a', '1'))
    const sent: string[] = []
    const r = await q.replay((i) => { sent.push(queueKey(i)); return Promise.resolve() }, () => false)
    expect(sent).toEqual(['c:1', 'b:default:a'])
    expect(r).toEqual({ sent: 2, dropped: 0, left: 0 })
    expect(kv.get('offline.queue')).toBeNull()
  })

  it('stops at a network error and keeps the rest', async () => {
    const q = new ProgressQueue(new MemoryKV())
    q.enqueue(ch(1, 1))
    q.enqueue(ch(2, 2))
    q.enqueue(ch(3, 3))
    let calls = 0
    const r = await q.replay((i) => {
      calls++
      return i.kind === 'chapter' && i.id === 2 ? Promise.reject(new Error('net')) : Promise.resolve()
    }, () => true)
    expect(calls).toBe(2)
    expect(r.sent).toBe(1)
    expect(r.left).toBe(2)
    expect(q.pending().map((i) => queueKey(i))).toEqual(['c:2', 'c:3'])
  })

  it('drops an item the server rejects and carries on', async () => {
    const q = new ProgressQueue(new MemoryKV())
    q.enqueue(ch(1, 1))
    q.enqueue(ch(2, 2))
    const r = await q.replay((i) => (i.kind === 'chapter' && i.id === 1 ? Promise.reject(new Error('404')) : Promise.resolve()), () => false)
    expect(r).toEqual({ sent: 1, dropped: 1, left: 0 })
  })

  it('ignores a second replay while one is running', async () => {
    const q = new ProgressQueue(new MemoryKV())
    q.enqueue(ch(1, 1))
    let release: () => void = () => undefined
    const first = q.replay(() => new Promise<void>((res) => { release = res }), () => false)
    const second = await q.replay(() => Promise.resolve(), () => false)
    expect(second.sent).toBe(0)
    expect(second.left).toBe(1)
    release()
    expect((await first).sent).toBe(1)
  })
})
