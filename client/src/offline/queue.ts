// Progress writes that failed because the network was down. The latest write per chapter /
// book is kept (older ones are obsolete) and replayed in order once the server is reachable.
// Pure logic over the KV interface so it can be tested without a browser.

import type { KV } from './index-store'

export type QueuedProgress =
  | { kind: 'chapter'; id: number; lastPageRead: number; isRead: boolean }
  | { kind: 'book'; id: string; profile: string; locator: string; percent: number; finished: boolean }

const QUEUE_KEY = 'offline.queue'

export function queueKey(item: QueuedProgress): string {
  return item.kind === 'chapter' ? 'c:' + item.id : 'b:' + item.profile + ':' + item.id
}

export interface ReplayResult {
  sent: number
  dropped: number
  left: number
}

export class ProgressQueue {
  private items: QueuedProgress[] = []
  private busy = false

  constructor(private readonly kv: KV, private readonly storeKey: string = QUEUE_KEY) {
    try {
      const raw = kv.get(storeKey)
      this.items = raw ? (JSON.parse(raw) as QueuedProgress[]) : []
    } catch (e) {
      this.items = []
    }
  }

  private save(): void {
    if (this.items.length) this.kv.set(this.storeKey, JSON.stringify(this.items))
    else this.kv.remove(this.storeKey)
  }

  size(): number {
    return this.items.length
  }

  pending(): QueuedProgress[] {
    return this.items.slice()
  }

  /** Queues a write, replacing an older one for the same chapter / book (it keeps its place). */
  enqueue(item: QueuedProgress): void {
    const k = queueKey(item)
    const i = this.items.findIndex((x) => queueKey(x) === k)
    if (i >= 0) this.items[i] = item
    else this.items.push(item)
    this.save()
  }

  /**
   * Sends everything queued, oldest first. A success removes the item. When `isNetworkError`
   * says the failure is the network, replay stops there and keeps the rest; any other error
   * (the server rejected it: the chapter or book is gone) drops that item.
   */
  replay(send: (item: QueuedProgress) => Promise<unknown>, isNetworkError: (e: unknown) => boolean): Promise<ReplayResult> {
    const res: ReplayResult = { sent: 0, dropped: 0, left: 0 }
    if (this.busy) {
      res.left = this.items.length
      return Promise.resolve(res)
    }
    this.busy = true
    const step = (): Promise<ReplayResult> => {
      const item = this.items[0]
      if (!item) return Promise.resolve(res)
      return send(item).then(
        () => { res.sent++; this.drop(item) },
        (e) => {
          if (isNetworkError(e)) return Promise.reject(e)
          res.dropped++
          this.drop(item)
          return undefined
        },
      ).then(step)
    }
    return step().then(
      () => { this.busy = false; res.left = this.items.length; return res },
      () => { this.busy = false; res.left = this.items.length; return res },
    )
  }

  private drop(item: QueuedProgress): void {
    const i = this.items.indexOf(item)
    if (i >= 0) this.items.splice(i, 1)
    this.save()
  }
}

/** A Map-backed KV (tests, and the fallback when localStorage is unavailable). */
export class MemoryKV implements KV {
  private m: { [k: string]: string } = {}
  get(key: string): string | null { return key in this.m ? this.m[key] : null }
  set(key: string, value: string): void { this.m[key] = value }
  remove(key: string): void { delete this.m[key] }
}
