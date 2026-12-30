// The Zod service worker: what makes the page installable as an app and lets its shell open when the server is not answering.
// It never touches the API, sockets or the MCP endpoint, and it never serves an old page when the network works (pages are network-first),
// so a content update shows at the next load. Only the app's own built files (hashed bundles, fonts, icons) are kept for offline.
const CACHE = 'zod-shell-v1'
// the app may live under a path (GitHub Pages: /zod-pwa/): every pattern below is read relative to where this worker is
const BASE = new URL(self.registration?.scope || self.location.href).pathname.replace(/\/$/, '')
// Hashed bundles never change under their name: cache-first. Everything else kept for offline (icons, manifest, fonts, vendor) can change under its name,
// so the network is asked first and the saved copy is used only when it fails.
const HASHED = /^\/assets\/[^/]+-[a-z0-9]{6,}\.(js|css)$/i
const KEEP = [
  /^\/assets\//,
  /^\/fonts\//,
  /^\/vendor\//,
  /^\/icon-/,
  /^\/apple-touch-icon\.png$/,
  /^\/favicon-/,
  /^\/manifest\.webmanifest$/,
]

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET' || req.headers.has('range')) return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  const path = url.pathname.startsWith(`${BASE}/`) ? url.pathname.slice(BASE.length) : url.pathname
  if (/^\/(api|mcp|zod-browser|ws)(\/|$)/.test(path)) return

  if (req.mode === 'navigate') {
    // the page: the network first; the saved copy only when the network fails
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            void caches.open(CACHE).then((c) => c.put('/', copy))
          }
          return res
        })
        .catch(() => caches.match('/').then((r) => r || Response.error())),
    )
    return
  }
  if (!KEEP.some((re) => re.test(path))) return
  const store = (res) => {
    if (res.ok) {
      const copy = res.clone()
      void caches.open(CACHE).then((c) => c.put(req, copy))
    }
    return res
  }
  if (HASHED.test(path)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then(store)))
    return
  }
  e.respondWith(
    fetch(req)
      .then(store)
      .catch(() => caches.match(req).then((hit) => hit || Response.error())),
  )
})
