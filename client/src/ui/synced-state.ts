// The hook over synced-core.ts (kept apart so the logic tests do not load the app shell).

import { useEffect, useRef, useState } from 'preact/hooks'
import { fetchSynced, loadSynced, storeSynced } from './synced-core'
import { useApp } from './app'

/** The synced value as state: cached at once, refreshed from the companion (when `refresh` changes and on `online`). */
export function useSyncedState<T>(key: string, sanitize: (v: Partial<T> | null) => T, empty: T, refresh?: unknown): [T, (v: T) => void] {
  const { companion, companionOk } = useApp()
  const api = companionOk ? companion : null
  const [value, setValue] = useState<T>(() => loadSynced(key, sanitize))
  const live = useRef(true)
  const load = () => { fetchSynced(api, key, sanitize, empty).then((v) => { if (live.current) setValue(v) }) }
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  useEffect(() => {
    load()
    window.addEventListener('online', load)
    return () => window.removeEventListener('online', load)
  }, [api, key, refresh])
  const set = (v: T) => { setValue(v); storeSynced(api, key, v) }
  return [value, set]
}
