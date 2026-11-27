import { render } from 'preact'
// First: puts Line's TV shell settings on window.__transitApp before anything logs or reads the shell.
import './app-config'
import { installRemoteLog } from './ui/transit/src/shell/remote-log'
// transit-ui first (fonts, tokens, Line's accent, base components, shell nav), then Line's own
// styles; the reader styles load with the readers, after these.
import './ui/transit/src/fonts.css'
import './ui/transit/src/tokens.css'
import './ui/transit/src/accent.css'
import './ui/transit/src/base.css'
import './ui/transit/src/nav.css'
import './ui/styles.css'
import './ui/l3.css'
import { registerServiceWorker } from './offline/register'
import { isTizen } from './platform'
import { App } from './ui/app'

// Acrylic glass blur (transit-ui glass.web.css): web builds only. It uses backdrop-filter, which
// Chromium 63 lacks and the Tizen guard rejects, so the TV build drops this import; the TV keeps
// the no-blur glass from base.css.
if (!__TIZEN__) void import('./ui/transit/src/glass.web.css')

// The TV layout (rail, sizes) is pure CSS on html.tv: set it before the first paint, and only
// ever with classList so other classes (html.keys) survive.
// Errors from the very start; sent once the server is known (TV only, or ?debugLog=1).
installRemoteLog()

if (isTizen) document.documentElement.classList.add('tv', 'keys')

let root = document.getElementById('app')
if (!root) {
  root = document.createElement('div')
  root.id = 'app'
  document.body.appendChild(root)
}
render(<App />, root)

// PWA: public/sw.js caches the app shell and the downloaded pages and books (no-op on Tizen / Windows).
registerServiceWorker()
