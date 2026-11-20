import { render } from 'preact'
import './ui/styles.css'
import { App } from './ui/app'

// EXTENSION POINT (PWA): register the service worker here (shells/pwa/), e.g.
//   if ('serviceWorker' in navigator && !isTizen) navigator.serviceWorker.register('./sw.js')
// Image URLs all come from MangaApi.imageUrl / CompanionApi, so a worker can cache them.

let root = document.getElementById('app')
if (!root) {
  root = document.createElement('div')
  root.id = 'app'
  document.body.appendChild(root)
}
render(<App />, root)
