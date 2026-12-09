// Typed client for the Line server's own API (docs/api.md): health, profiles, books, imports.
// The ebook readers (PDF / EPUB / CBZ) build on bookFileUrl / bookPageUrl / putProgress.

import { gate401, gateInit, media } from './gate'
import { joinUrl } from './server'
import type {
  Book, BookPageInfo, BookProgress, BookSort, Health, ImportStatus, Profile, ServerConfig,
} from './types'

export const DEFAULT_PROFILE = 'default'

export class LineApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message)
  }
}

export function bookQuery(opts: { q?: string; folder?: string; sort?: BookSort }): string {
  const parts: string[] = []
  if (opts.q) parts.push('q=' + encodeURIComponent(opts.q))
  if (opts.folder) parts.push('folder=' + encodeURIComponent(opts.folder))
  if (opts.sort) parts.push('sort=' + opts.sort)
  return parts.length ? '?' + parts.join('&') : ''
}

export class CompanionApi {
  /**
   * @param base Line server base URL ('' = same origin).
   * @param profileId Sent as X-Line-Profile on book calls.
   */
  constructor(public readonly base: string, public profileId: string = DEFAULT_PROFILE) {}

  url(path: string): string {
    return joinUrl(this.base, path)
  }

  private request<T>(method: string, path: string, body?: BodyInit | object, withProfile?: boolean, keepalive?: boolean): Promise<T> {
    const headers: { [k: string]: string } = { Accept: 'application/json' }
    if (withProfile) headers['X-Line-Profile'] = this.profileId
    let payload: BodyInit | undefined
    if (body instanceof FormData || body instanceof Blob || body instanceof ArrayBuffer) {
      payload = body as BodyInit
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
      payload = JSON.stringify(body)
    }
    const gi = gateInit()
    const init: RequestInit = { method, headers: { ...headers, ...gi.headers }, body: payload, credentials: gi.credentials }
    if (keepalive) init.keepalive = true
    return fetch(this.url(path), init).then(
      (res) => {
        gate401(res.status)
        if (res.status === 204) return undefined as unknown as T
        return res.text().then((text) => {
          let json: unknown = null
          try {
            json = text ? JSON.parse(text) : null
          } catch (e) {
            json = null
          }
          if (!res.ok) {
            const err = json ? (json as { error?: string }).error : undefined
            throw new LineApiError(err || 'Line server error ' + res.status, res.status)
          }
          return json as T
        })
      },
      () => { throw new LineApiError('Cannot reach the Line server', 0) },
    )
  }

  // health / config
  health(): Promise<Health> { return this.request('GET', '/api/health') }
  config(): Promise<ServerConfig> { return this.request('GET', '/api/config') }

  // synced state (shared by every device, not per profile)
  getState<T>(key: string): Promise<T | null> {
    return this.request<T>('GET', '/api/state/' + encodeURIComponent(key)).catch((e) => {
      if (e instanceof LineApiError && e.status === 404) return null
      throw e
    })
  }
  putState(key: string, value: unknown): Promise<void> {
    return this.request<void>('PUT', '/api/state/' + encodeURIComponent(key), value as object)
  }

  // profiles
  profiles(): Promise<Profile[]> { return this.request('GET', '/api/profiles') }
  createProfile(name: string, color: string): Promise<Profile> {
    return this.request('POST', '/api/profiles', { name, color })
  }
  deleteProfile(id: string): Promise<void> {
    return this.request('DELETE', '/api/profiles/' + encodeURIComponent(id))
  }

  // books
  books(opts: { q?: string; folder?: string; sort?: BookSort } = {}): Promise<Book[]> {
    return this.request('GET', '/api/books' + bookQuery(opts), undefined, true)
  }
  folders(): Promise<string[]> { return this.request('GET', '/api/books/folders') }
  book(id: string): Promise<Book> {
    return this.request('GET', '/api/books/' + encodeURIComponent(id), undefined, true)
  }
  /** The raw file (supports Range: hand it to pdf.js / epub.js). */
  bookFileUrl(id: string): string { return media(this.url('/api/books/' + encodeURIComponent(id) + '/file')) }
  bookCoverUrl(id: string): string { return media(this.url('/api/books/' + encodeURIComponent(id) + '/cover')) }
  bookPages(id: string): Promise<{ count: number; pages: BookPageInfo[] }> {
    return this.request('GET', '/api/books/' + encodeURIComponent(id) + '/pages')
  }
  bookPageUrl(id: string, index: number, maxWidth?: number): string {
    return media(this.url('/api/books/' + encodeURIComponent(id) + '/pages/' + index + (maxWidth ? '?maxWidth=' + maxWidth : '')))
  }
  putCover(id: string, image: Blob): Promise<void> {
    return this.request('PUT', '/api/books/' + encodeURIComponent(id) + '/cover', image)
  }
  /** Small, and often sent as the reader is backgrounded or closed, so it uses fetch keepalive. */
  putProgress(id: string, p: { locator: string; percent: number; finished: boolean }): Promise<BookProgress> {
    return this.request('PUT', '/api/books/' + encodeURIComponent(id) + '/progress', p, true, true)
  }
  upload(file: File, folder?: string): Promise<Book> {
    const form = new FormData()
    form.append('file', file)
    return this.request('POST', '/api/books/upload' + (folder ? '?folder=' + encodeURIComponent(folder) : ''), form, true)
  }
  rescan(): Promise<{ count: number }> { return this.request('POST', '/api/books/rescan') }

  // Komikku / Tachiyomi backups
  importTachibk(file: File): Promise<{ jobId: string }> {
    const form = new FormData()
    form.append('file', file)
    return this.request('POST', '/api/import/tachibk', form)
  }
  importStatus(jobId: string): Promise<ImportStatus> {
    return this.request('GET', '/api/import/' + encodeURIComponent(jobId))
  }

  /** Thumbnails / pages downscaled by the server (TV); `path` is Suwayomi-relative. */
  imgUrl(path: string, width?: number): string {
    return media(this.url('/api/img?u=' + encodeURIComponent(path) + (width ? '&w=' + width : '')))
  }
}
