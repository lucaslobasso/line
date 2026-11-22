// "Take me to Browse -> Extensions": Browse stays mounted, so the request is a flag plus an event.

let pending = false
const EVENT = 'line:browse-extensions'

export function requestExtensionsTab(): void {
  pending = true
  window.dispatchEvent(new Event(EVENT))
}

/** Consumes a pending request. */
export function takeExtensionsRequest(): boolean {
  const p = pending
  pending = false
  return p
}

export function onExtensionsRequest(fn: () => void): () => void {
  window.addEventListener(EVENT, fn)
  return () => window.removeEventListener(EVENT, fn)
}
