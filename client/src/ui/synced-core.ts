// A value kept in localStorage (instant, works offline) and mirrored in the Line companion
// (`/api/state/{key}`) so every device sees the same thing. Used for what Remove / Clear hid on
// History and Updates. The companion is the truth; the local copy is the cache and the outbox.

import type { CompanionApi } from '../api/companion'
import { loadJson, saveJson } from '../store'

export interface SyncInput {
  /** The cache holds a non-empty value. */
  local: boolean
  /** A local change was not uploaded yet (even an empty one: it is deliberate). */
  dirty: boolean
  /** Server answer: 'unreachable' (error), 'unset' (404) or 'set'. */
  server: 'unreachable' | 'unset' | 'set'
}

export type SyncAction = 'use-local' | 'upload-local' | 'use-server'

/**
 * What to do after asking the server.
 * - unreachable: keep the cache.
 * - dirty cache (a change that never reached the server), or server unset while the cache has something (one-time migration): upload the cache.
 * - otherwise the server wins.
 */
export function decideSync(i: SyncInput): SyncAction {
  if (i.server === 'unreachable') return 'use-local'
  if (i.dirty) return 'upload-local'
  if (i.server === 'unset') return i.local ? 'upload-local' : 'use-local'
  return 'use-server'
}

export const dirtyKey = (key: string) => key + '.dirty'
const isEmpty = (v: unknown, empty: unknown) => JSON.stringify(v) === JSON.stringify(empty)

export function loadSynced<T>(key: string, sanitize: (v: Partial<T> | null) => T): T {
  return sanitize(loadJson<T>(key))
}

/** Reads the cache, asks the companion and settles the two (see decideSync). Never rejects. */
export function fetchSynced<T>(companion: CompanionApi | null, key: string, sanitize: (v: Partial<T> | null) => T, empty: T): Promise<T> {
  const local = loadSynced(key, sanitize)
  if (!companion) return Promise.resolve(local)
  const dirty = loadJson<boolean>(dirtyKey(key)) === true
  const upload = () => companion.putState(key, local).then(
    () => { saveJson(dirtyKey(key), null); return local },
    () => { saveJson(dirtyKey(key), true); return local },
  )
  return companion.getState<T>(key).then(
    (srv) => {
      const action = decideSync({ local: !isEmpty(local, empty), dirty, server: srv === null ? 'unset' : 'set' })
      if (action === 'upload-local') return upload()
      if (action === 'use-local' || srv === null) return local
      const value = sanitize(srv as Partial<T>)
      saveJson(key, value)
      return value
    },
    () => local,
  )
}

/** Saves locally, then uploads; a failed upload leaves the dirty flag for the next load / `online`. */
export function storeSynced<T>(companion: CompanionApi | null, key: string, value: T): Promise<void> {
  saveJson(key, value)
  if (!companion) return Promise.resolve()
  saveJson(dirtyKey(key), true)
  return companion.putState(key, value).then(() => saveJson(dirtyKey(key), null), () => undefined)
}
