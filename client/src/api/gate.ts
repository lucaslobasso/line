// The transit PIN gate, seen from Line's API layer (transit-ui docs/integration.md section 12).
// Web / Windows app: the session cookie goes along (the Windows host adds X-Transit-Device itself), nothing here changes.
// Installed TV app: the device key is in window.__TRANSIT_DEVICE__; requests carry it as a header, credentials are
// omitted (file:// + CORS *), and media URLs (img, pdf.js, epub.js ...) carry a short-lived ?tt= media token.

import { authCredentials, authHeaders, keepMediaToken, notifyUnauthorized, withMediaToken } from '../ui/transit/src/auth/auth'
import type { MediaToken } from '../ui/transit/src/auth/auth'
import { deviceKey } from '../ui/transit/src/shell/shell'

let token: string | null = null

/** Extra fetch options of the gate: the device header and the credentials mode. */
export function gateInit(): { headers: { [name: string]: string }; credentials: 'include' | 'omit' } {
  const key = deviceKey()
  return { headers: authHeaders(key), credentials: authCredentials(key) }
}

/** A 401 from the server: the gate checks again (and shows the PIN screen when needed). */
export function gate401(status: number): void {
  if (status === 401) notifyUnauthorized()
}

/** Adds the media token to a media URL of the Line server. Only an installed TV app has one; the web URL is unchanged. */
export function media(url: string): string {
  return withMediaToken(url, token)
}

export function setMediaToken(t: string | null): void {
  token = t
}

/**
 * Keeps the media token fresh while the app runs. Does nothing without a device key (web, Windows app).
 * `onFirst` fires after the first answer (token or failure), so the UI can wait for it before loading images.
 */
export function startMediaToken(base: string, onFirst: () => void): () => void {
  const key = deviceKey()
  if (!key) {
    onFirst()
    return () => undefined
  }
  let first = true
  const stop = keepMediaToken(base, key, (t: MediaToken | null) => {
    token = t ? t.token : null
    if (first) {
      first = false
      onFirst()
    }
  })
  return () => {
    stop()
    token = null
  }
}
