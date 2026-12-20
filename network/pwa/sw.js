// The server supplies a new revision whenever the public shell changes.
const cacheName = 'folio-shell-__REVISION__'
const shell = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-180.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      await cache.addAll(shell)
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('folio-shell-') && name !== cacheName) await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})

// Folio.html bundles the editor, font and cover. Only the public UI and
// icons are cached. Workspace requests and MCP always go to the server.
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || request.headers.has('authorization')) return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !shell.includes(url.pathname)) return
  event.respondWith(
    (async () => {
      try {
        return await fetch(request)
      } catch (error) {
        const fallback = await (await caches.open(cacheName)).match(url.pathname)
        if (fallback) return fallback
        throw error
      }
    })(),
  )
})
