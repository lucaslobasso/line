import { describe, expect, it } from 'vitest'
import source from '../../public/sw.js?raw'
import { SW_BUILD_PLACEHOLDER, buildId, stampServiceWorker } from './sw-version'

// public/sw.js is plain JS served as-is; load its pure helpers the way a worker would see them.
interface SwExports {
  classify: (p: string, m: string, same: boolean, mode?: string) => string
  parseRange: (h: string, n: number) => { start: number; end: number } | null
  staleCaches: (names: string[], current: string) => string[]
  SHELL_CACHE: string
}
function load(src: string): SwExports {
  const mod = { exports: {} as SwExports }
  new Function('module', src)(mod)
  return mod.exports
}
const { classify, parseRange, staleCaches } = load(source)

describe('service worker routing', () => {
  it('serves downloaded manga pages, book pages, files and covers cache first', () => {
    expect(classify('/suwayomi/api/v1/manga/4/chapter/12/page/3', 'GET', true)).toBe('offline')
    expect(classify('/api/books/abc/pages/7', 'GET', true)).toBe('offline')
    expect(classify('/api/books/abc/file', 'GET', true)).toBe('offline')
    expect(classify('/api/books/abc/cover', 'GET', true)).toBe('offline')
  })

  it('leaves the rest of the API, Suwayomi and other origins to the network', () => {
    expect(classify('/api/books', 'GET', true)).toBe('network')
    expect(classify('/api/books/abc/progress', 'PUT', true)).toBe('network')
    expect(classify('/suwayomi/api/graphql', 'GET', true)).toBe('network')
    expect(classify('/api/health', 'GET', true)).toBe('network')
    expect(classify('/assets/app.js', 'GET', false)).toBe('network')
    expect(classify('/suwayomi/api/v1/manga/4/chapter/12/page/3', 'POST', true)).toBe('network')
  })

  it('loads pages from the network first (a cached index names files a deploy removed)', () => {
    expect(classify('/', 'GET', true, 'navigate')).toBe('page')
    expect(classify('/library', 'GET', true, 'navigate')).toBe('page')
    expect(classify('/api/books/abc/file', 'GET', true, 'navigate')).toBe('offline')
    expect(classify('/api/health', 'GET', true, 'navigate')).toBe('network')
  })

  it('treats the app files as the shell', () => {
    expect(classify('/', 'GET', true)).toBe('shell')
    expect(classify('/assets/index-abc.js', 'GET', true)).toBe('shell')
    expect(classify('/manifest.webmanifest', 'GET', true)).toBe('shell')
  })
})

describe('service worker cache per build', () => {
  it('names the shell cache after the build the build step stamps in', () => {
    expect(source).toContain(SW_BUILD_PLACEHOLDER)
    const built = load(stampServiceWorker(source, 'abc1234'))
    expect(built.SHELL_CACHE).toBe('line-shell-abc1234')
    expect(() => stampServiceWorker('var x = 1', 'abc')).toThrow()
  })

  it('purges older shell caches on activate, never the offline downloads', () => {
    const names = ['line-shell-v1', 'line-shell-old0001', 'line-shell-new0002', 'line-offline', 'other-app']
    expect(staleCaches(names, 'line-shell-new0002')).toEqual(['line-shell-v1', 'line-shell-old0001'])
  })

  it('derives a stable build id from the output file names', () => {
    const a = buildId(['assets/index-AAA.js', 'index.html', 'assets/index-BBB.css'])
    expect(a).toMatch(/^[0-9a-z]{7}$/)
    expect(buildId(['index.html', 'assets/index-BBB.css', 'assets/index-AAA.js'])).toBe(a)
    expect(buildId(['assets/index-AAC.js', 'index.html', 'assets/index-BBB.css'])).not.toBe(a)
  })
})

describe('service worker Range answers', () => {
  it('parses byte ranges against the file size', () => {
    expect(parseRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 })
    expect(parseRange('bytes=900-', 1000)).toEqual({ start: 900, end: 999 })
    expect(parseRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 })
    expect(parseRange('bytes=0-5000', 1000)).toEqual({ start: 0, end: 999 })
  })

  it('rejects unsatisfiable or malformed ranges', () => {
    expect(parseRange('bytes=1000-', 1000)).toBeNull()
    expect(parseRange('bytes=5-2', 1000)).toBeNull()
    expect(parseRange('items=0-1', 1000)).toBeNull()
    expect(parseRange('', 1000)).toBeNull()
  })
})
