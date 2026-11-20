import { render } from 'preact'
import './ui/styles.css'
import { registerServiceWorker } from './offline/register'
import { App } from './ui/app'

let root = document.getElementById('app')
if (!root) {
  root = document.createElement('div')
  root.id = 'app'
  document.body.appendChild(root)
}
render(<App />, root)

// PWA: public/sw.js caches the app shell and the downloaded pages and books (no-op on Tizen / Windows).
registerServiceWorker()
