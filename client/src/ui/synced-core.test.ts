import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompanionApi } from '../api/companion'
import { decideSync, dirtyKey, fetchSynced, storeSynced } from './synced-core'
import { EMPTY_UPDATES, sanitizeUpdates } from './screens/list-hide'
import type { UpdatesHidden } from './screens/list-hide'

describe('decideSync', () => {
  it('keeps the cache when the companion cannot be reached', () => {
    expect(decideSync({ local: true, dirty: false, server: 'unreachable' })).toBe('use-local')
  })
  it('uploads a change that never reached the server, before trusting the server', () => {
    expect(decideSync({ local: true, dirty: true, server: 'set' })).toBe('upload-local')
    expect(decideSync({ local: false, dirty: true, server: 'set' })).toBe('upload-local')
  })
  it('migrates an existing local value when the server has none', () => {
    expect(decideSync({ local: true, dirty: false, server: 'unset' })).toBe('upload-local')
    expect(decideSync({ local: false, dirty: false, server: 'unset' })).toBe('use-local')
  })
  it('otherwise the server wins', () => {
    expect(decideSync({ local: true, dirty: false, server: 'set' })).toBe('use-server')
  })
})

// A tiny in-memory localStorage and companion.
function memoryStorage() {
  const m: { [k: string]: string } = {}
  return {
    getItem: (k: string) => (k in m ? m[k] : null),
    setItem: (k: string, v: string) => { m[k] = v },
    removeItem: (k: string) => { delete m[k] },
  }
}

function fakeCompanion(server: { v: unknown }, opts: { down?: boolean } = {}) {
  const puts: unknown[] = []
  const api = {
    getState: () => (opts.down ? Promise.reject(new Error('down')) : Promise.resolve(server.v)),
    putState: (_k: string, v: unknown) => {
      if (opts.down) return Promise.reject(new Error('down'))
      puts.push(v)
      server.v = v
      return Promise.resolve()
    },
  }
  return { api: api as unknown as CompanionApi, puts }
}

const KEY = 'updates.hidden'
let ls = memoryStorage()
const store = () => ls
const local = () => JSON.parse(store().getItem('line.' + KEY) || 'null')

describe('fetchSynced / storeSynced', () => {
  beforeEach(() => { ls = memoryStorage(); vi.stubGlobal('localStorage', ls) })
  afterEach(() => vi.unstubAllGlobals())

  const run = (api: CompanionApi | null) => fetchSynced<UpdatesHidden>(api, KEY, sanitizeUpdates, EMPTY_UPDATES)

  it('adopts the server value and caches it', async () => {
    const { api } = fakeCompanion({ v: { before: 7, ids: [1] } })
    expect(await run(api)).toEqual({ before: 7, ids: [1] })
    expect(local()).toEqual({ before: 7, ids: [1] })
  })

  it('uploads existing local removals once when the server has none', async () => {
    store().setItem('line.' + KEY, JSON.stringify({ before: 3, ids: [] }))
    const { api, puts } = fakeCompanion({ v: null })
    expect(await run(api)).toEqual({ before: 3, ids: [] })
    expect(puts).toEqual([{ before: 3, ids: [] }])
  })

  it('works locally without a companion', async () => {
    expect(await run(null)).toEqual(EMPTY_UPDATES)
  })

  it('a failed put leaves the dirty flag; the next load uploads it before trusting the server', async () => {
    const down = fakeCompanion({ v: { before: 1, ids: [] } }, { down: true })
    await storeSynced(down.api, KEY, { before: 9, ids: [2] })
    expect(local()).toEqual({ before: 9, ids: [2] })
    expect(store().getItem('line.' + dirtyKey(KEY))).toBe('true')
    const server = { v: { before: 1, ids: [] } as unknown }
    const up = fakeCompanion(server)
    expect(await run(up.api)).toEqual({ before: 9, ids: [2] })
    expect(server.v).toEqual({ before: 9, ids: [2] })
    expect(store().getItem('line.' + dirtyKey(KEY))).toBeNull()
  })

  it('a successful put clears the dirty flag', async () => {
    const { api, puts } = fakeCompanion({ v: null })
    await storeSynced(api, KEY, { before: 4, ids: [] })
    expect(puts).toHaveLength(1)
    expect(store().getItem('line.' + dirtyKey(KEY))).toBeNull()
  })
})
