import { render } from 'preact'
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

// The TV layout (rail, sizes) is pure CSS on html.tv: set it before the first paint, and only
// ever with classList so other classes (html.keys) survive.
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
