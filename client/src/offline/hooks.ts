import { useEffect, useState } from 'preact/hooks'
import { subscribeDownloads } from './downloads'

/** Re-renders the component whenever a download starts, advances, ends or an item is removed. */
export function useOffline(): void {
  const [, setN] = useState(0)
  useEffect(() => subscribeDownloads(() => setN((n) => n + 1)), [])
}
