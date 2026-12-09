import { afterEach, describe, expect, it, vi } from 'vitest'
import { bookQuery, CompanionApi, LineApiError } from './companion'
import { joinUrl, normalizeServer, originBase } from './server'

interface Call { url: string; init: RequestInit }

function mockFetch(status: number, body: unknown): Call[] {
  const calls: Call[] = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const text = body === undefined ? '' : JSON.stringify(body)
    return Promise.resolve({ ok: status >= 200 && status < 300, status, text: () => Promise.resolve(text) })
  })
  return calls
}

afterEach(() => vi.unstubAllGlobals())

describe('server url', () => {
  it('normalizes typed addresses', () => {
    expect(normalizeServer('192.168.1.20')).toBe('http://192.168.1.20:7337')
    expect(normalizeServer(' nas:8080/ ')).toBe('http://nas:8080')
    expect(normalizeServer('https://companion.example.com/')).toBe('https://companion.example.com:7337')
    expect(normalizeServer('https://companion.example.com/sub')).toBe('https://companion.example.com/sub')
    expect(normalizeServer('')).toBe('')
  })

  it('uses the same origin over http(s) and needs an address on file://', () => {
    expect(originBase('http:')).toBe('')
    expect(originBase('https:')).toBe('')
    expect(originBase('file:')).toBe(null)
  })

  it('joins base and path', () => {
    expect(joinUrl('', '/api/health')).toBe('/api/health')
    expect(joinUrl('http://tv:7337', 'api/x')).toBe('http://tv:7337/api/x')
    expect(joinUrl('http://tv:7337', 'https://cdn/x.jpg')).toBe('https://cdn/x.jpg')
  })
})

describe('CompanionApi', () => {
  it('builds book queries', () => {
    expect(bookQuery({})).toBe('')
    expect(bookQuery({ q: 'dune messiah', sort: 'recent' })).toBe('?q=dune%20messiah&sort=recent')
  })

  it('sends the profile header on book calls', () => {
    const calls = mockFetch(200, [])
    const api = new CompanionApi('http://nas:7337', 'kid')
    return api.books({ folder: 'Comics' }).then((books) => {
      expect(books).toEqual([])
      expect(calls[0].url).toBe('http://nas:7337/api/books?folder=Comics')
      expect((calls[0].init.headers as { [k: string]: string })['X-Line-Profile']).toBe('kid')
    })
  })

  it('sends JSON progress', () => {
    const calls = mockFetch(200, { locator: '3', percent: 0.5, updatedAt: 'x', finished: false })
    const api = new CompanionApi('')
    return api.putProgress('b1', { locator: '3', percent: 0.5, finished: false }).then((p) => {
      expect(p.locator).toBe('3')
      expect(calls[0].url).toBe('/api/books/b1/progress')
      expect(calls[0].init.method).toBe('PUT')
      expect(JSON.parse(calls[0].init.body as string)).toEqual({ locator: '3', percent: 0.5, finished: false })
    })
  })

  it('turns { error } bodies into LineApiError', () => {
    mockFetch(404, { error: 'No such book' })
    return new CompanionApi('').book('x').then(
      () => { throw new Error('should fail') },
      (e: LineApiError) => {
        expect(e).toBeInstanceOf(LineApiError)
        expect(e.message).toBe('No such book')
        expect(e.status).toBe(404)
      },
    )
  })

  it('builds file and page URLs', () => {
    const api = new CompanionApi('http://nas:7337')
    expect(api.bookFileUrl('a b')).toBe('http://nas:7337/api/books/a%20b/file')
    expect(api.bookPageUrl('id', 3, 1200)).toBe('http://nas:7337/api/books/id/pages/3?maxWidth=1200')
    expect(api.imgUrl('/api/v1/manga/4/thumbnail', 300)).toBe(
      'http://nas:7337/api/img?u=%2Fapi%2Fv1%2Fmanga%2F4%2Fthumbnail&w=300')
  })
})

describe('synced state', () => {
  it('GETs a stored value and maps 404 to null', async () => {
    const calls = mockFetch(200, { before: 1, ids: [] })
    expect(await new CompanionApi('').getState('updates.hidden')).toEqual({ before: 1, ids: [] })
    expect(calls[0].url).toBe('/api/state/updates.hidden')
    mockFetch(404, { error: 'not set' })
    expect(await new CompanionApi('').getState('updates.hidden')).toBeNull()
    mockFetch(500, { error: 'boom' })
    await expect(new CompanionApi('').getState('updates.hidden')).rejects.toBeInstanceOf(LineApiError)
  })

  it('PUTs the value as JSON', async () => {
    const calls = mockFetch(204, undefined)
    await new CompanionApi('').putState('history.hidden', { before: 2, series: {} })
    expect(calls[0].init.method).toBe('PUT')
    expect(calls[0].init.body).toBe('{"before":2,"series":{}}')
  })
})

describe('CompanionApi.putProgress', () => {
  it('sends book progress with keepalive so it survives the page being hidden or closed', async () => {
    const calls = mockFetch(200, { locator: '3', percent: 0.3, updatedAt: '', finished: false })
    const api = new CompanionApi('')
    await api.putProgress('b1', { locator: '3', percent: 0.3, finished: false })
    await api.rescan().then(undefined, () => undefined)
    expect(calls[0].init.keepalive).toBe(true)
    expect(calls[1].init.keepalive).toBeUndefined()
  })
})
