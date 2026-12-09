import { afterEach, describe, expect, it, vi } from 'vitest'
import { isNetworkError, progressQueue, sendChapterProgress } from '../offline/sync'
import { SuwayomiApi } from './suwayomi'

function answer(status: number, body: unknown) {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })))
}

describe('SuwayomiApi errors', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('treats a 502 from the Line proxy (Suwayomi down) as a network error', async () => {
    answer(502, { error: 'suwayomi unreachable' })
    const e = await new SuwayomiApi('').gql('{ x }').then(() => null, (err) => err)
    expect(isNetworkError(e)).toBe(true)
  })

  it('queues chapter progress while Suwayomi is down behind the proxy', async () => {
    answer(504, { error: 'timeout' })
    const before = progressQueue.size()
    await sendChapterProgress(new SuwayomiApi(''), 7, { lastPageRead: 3, isRead: false })
    expect(progressQueue.size()).toBe(before + 1)
    expect(progressQueue.pending().pop()).toMatchObject({ kind: 'chapter', id: 7, lastPageRead: 3 })
  })

  it('keeps GraphQL errors as errors', async () => {
    answer(200, { errors: [{ message: 'bad field' }], data: null })
    const e = await new SuwayomiApi('').gql('{ x }').then(() => null, (err) => err)
    expect(isNetworkError(e)).toBe(false)
    expect(String(e.message)).toBe('bad field')
  })

  it('sends chapter progress with keepalive so it survives the page being hidden or closed', async () => {
    const inits: RequestInit[] = []
    vi.stubGlobal('fetch', (_u: string, init: RequestInit) => {
      inits.push(init)
      return Promise.resolve(new Response(JSON.stringify({ data: { updateChapters: { chapters: [] } } }), { status: 200 }))
    })
    const api = new SuwayomiApi('')
    await api.updateChapters([7], { lastPageRead: 3, isRead: false })
    await api.gql('{ x }').then(undefined, () => undefined)
    expect(inits[0].keepalive).toBe(true)
    expect(inits[1].keepalive).toBeUndefined()
  })
})
