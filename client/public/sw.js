// Line service worker (tablet PWA). Plain ES2017, no build step.
//  - page loads (navigations): network first, the cached index page when the server cannot be reached.
//    Never the cached page while online: after a deploy it names hashed files that are gone (blank page).
//  - app files (same-origin static files): stale-while-revalidate, so the app opens offline
//  - downloaded pages and files (cache 'line-offline', filled by src/offline/downloads.ts): cache first,
//    including HTTP Range answers for PDFs and EPUBs
//  - everything else (the API, Suwayomi, anything not downloaded): the network, untouched
// The shell cache is per build: the build stamps BUILD (src/offline/sw-version.ts), so a deploy
// ships a new sw.js, and activating it deletes the shell caches of older builds.
var BUILD = '__LINE_BUILD__'
var SHELL_PREFIX = 'line-shell-'
var SHELL_CACHE = SHELL_PREFIX + BUILD
var OFFLINE_CACHE = 'line-offline'

/** Cache names to delete on activate: other builds' shell caches (never the offline downloads). */
function staleCaches(names, current) {
  return names.filter(function (n) { return n.indexOf(SHELL_PREFIX) === 0 && n !== current })
}

// What the cache-first rule covers (paths are matched without the origin or query).
var OFFLINE_PATHS = [
  /^\/suwayomi\/api\/v1\/manga\/[^/]+\/chapter\/[^/]+\/page\/[^/]+$/,
  /^\/api\/books\/[^/]+\/pages\/[^/]+$/,
  /^\/api\/books\/[^/]+\/file$/,
  /^\/api\/books\/[^/]+\/cover$/,
]

/**
 * 'offline' (cache first), 'page' (network first, cached index offline), 'shell' (stale-while-revalidate)
 * or 'network' (do not intercept). `mode` is the request mode ('navigate' for page loads).
 */
function classify(pathname, method, sameOrigin, mode) {
  if (method !== 'GET' || !sameOrigin) return 'network'
  for (var i = 0; i < OFFLINE_PATHS.length; i++) if (OFFLINE_PATHS[i].test(pathname)) return 'offline'
  if (/^\/(api|suwayomi)\//.test(pathname)) return 'network'
  if (mode === 'navigate') return 'page'
  return 'shell'
}

/** "bytes=0-99" -> { start, end } clamped to size; null when it cannot be satisfied. */
function parseRange(header, size) {
  var m = /^bytes=(\d*)-(\d*)$/.exec(header || '')
  if (!m || (m[1] === '' && m[2] === '')) return null
  var start
  var end
  if (m[1] === '') {
    var n = parseInt(m[2], 10)
    start = Math.max(0, size - n)
    end = size - 1
  } else {
    start = parseInt(m[1], 10)
    end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1)
  }
  if (start > end || start >= size) return null
  return { start: start, end: end }
}

function rangedResponse(cached, rangeHeader) {
  return cached.blob().then(function (blob) {
    var r = parseRange(rangeHeader, blob.size)
    if (!r) {
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + blob.size } })
    }
    var headers = new Headers()
    headers.set('Content-Type', cached.headers.get('Content-Type') || 'application/octet-stream')
    headers.set('Content-Range', 'bytes ' + r.start + '-' + r.end + '/' + blob.size)
    headers.set('Content-Length', String(r.end - r.start + 1))
    headers.set('Accept-Ranges', 'bytes')
    return new Response(blob.slice(r.start, r.end + 1), { status: 206, headers: headers })
  })
}

function fromOffline(request) {
  return caches.open(OFFLINE_CACHE).then(function (cache) {
    return cache.match(request.url, { ignoreSearch: true }).then(function (hit) {
      if (!hit) return fetch(request)
      var range = request.headers.get('Range')
      return range ? rangedResponse(hit, range) : hit
    })
  })
}

/** Page loads: the server's index page; the cached one (the app is a single page) when it cannot be reached. */
function networkFirst(request) {
  var key = new Request(self.registration.scope)
  var cached = function () {
    return caches.open(SHELL_CACHE).then(function (cache) { return cache.match(key, { ignoreSearch: true }) })
  }
  return fetch(request).then(function (res) {
    if (res && res.ok && res.type === 'basic') {
      var copy = res.clone()
      caches.open(SHELL_CACHE).then(function (cache) { return cache.put(key, copy) }).then(undefined, function () {})
      return res
    }
    // A reverse proxy answering 5xx while Line is down: the cached app is more useful than its error page.
    if (res && res.status >= 500) return cached().then(function (hit) { return hit || res })
    return res
  }, function (err) {
    return cached().then(function (hit) {
      if (hit) return hit
      throw err
    })
  })
}

function staleWhileRevalidate(request) {
  return caches.open(SHELL_CACHE).then(function (cache) {
    return cache.match(request).then(function (hit) {
      var network = fetch(request).then(function (res) {
        if (res && res.ok && res.type === 'basic') cache.put(request, res.clone())
        return res
      })
      if (hit) {
        network.catch(function () {})
        return hit
      }
      return network
    })
  })
}

if (typeof self !== 'undefined' && self.addEventListener && typeof Response !== 'undefined') {
  self.addEventListener('install', function () { self.skipWaiting() })
  self.addEventListener('activate', function (e) {
    e.waitUntil(caches.keys().then(function (names) {
      return Promise.all(staleCaches(names, SHELL_CACHE).map(function (n) { return caches.delete(n) }))
    }).then(undefined, function () {}).then(function () { return self.clients.claim() }))
  })

  self.addEventListener('fetch', function (e) {
    var req = e.request
    var url = new URL(req.url)
    var kind = classify(url.pathname, req.method, url.origin === self.location.origin, req.mode)
    if (kind === 'offline') e.respondWith(fromOffline(req).catch(function () { return fetch(req) }))
    else if (kind === 'page') e.respondWith(networkFirst(req))
    else if (kind === 'shell') e.respondWith(staleWhileRevalidate(req))
  })

  // The page tells the worker which files make up the shell it just loaded (hashed names).
  self.addEventListener('message', function (e) {
    var d = e.data
    if (!d || d.type !== 'cache-shell' || !Array.isArray(d.urls)) return
    e.waitUntil(caches.open(SHELL_CACHE).then(function (cache) {
      return Promise.all(d.urls.map(function (u) {
        return cache.match(u).then(function (hit) {
          return hit || cache.add(u).catch(function () {})
        })
      }))
    }))
  })
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { classify: classify, parseRange: parseRange, staleCaches: staleCaches, SHELL_CACHE: SHELL_CACHE }
}

