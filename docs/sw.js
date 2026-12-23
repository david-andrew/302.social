// SPDX-License-Identifier: AGPL-3.0-only
// Bump this name when shipping the site. An update waits until active tabs have closed.
const version = '302-shell-81'
const scope = self.registration.scope
const cacheName = version + '@' + scope
const paths = [
  './',
  'index.html',
  'mock/',
  'mock/index.html',
  'guide.html',
  'host.html',
  'app/hosting.js',
  'app/device-pages.js',
  'verify.html',
  'source.html',
  'sw.js',
  'AGPL-3.0-only.txt',
  'protocol/MPL-2.0.txt',
  'protocol/CC0-1.0.txt',
  'protocol/revision.txt',
  'vendor/credits.txt',
  'vendor/jsQR-license.txt',
  'vendor/eff-large-wordlist.txt',
  'manifest.webmanifest',
  'style.css',
  'fonts/dm-sans.woff2',
  'fonts/space-grotesk.woff2',
  'fonts/dm-sans-license.txt',
  'fonts/space-grotesk-license.txt',
  'art/lucide-license.txt',
  'art/icons.svg',
  'art/icon.svg',
  'art/icon192.png',
  'art/icon512.png',
  'protocol/protocol.md',
  'protocol/vectors.json',
  'protocol/comparison.json',
  'protocol/meetings.txt',
  'protocol/replay.json',
  ...'LICENSE english spanish french italian portuguese czech japanese korean chinese_simplified chinese_traditional'
    .split(' ')
    .map((name) => 'words/' + name + '.txt'),
  ...'alerts approval audience author bonds call changes channel codec connection consensus delivery device-return devices encounter envelope events extensions fields history links live locks mail media membership network network-file pairing qr-parts reach receipts relay-access relay-view rendezvous review routes statement tools transfer translations words'
    .split(' ')
    .map((name) => 'protocol/' + name + '.js'),
  ...'access-methods account activity alerts attachments audience authors bond-invites calls call-view capture carrier chat-find compare consensus conversations demo device-names device-state device-sync device-unlock devices discovery dom drafts edition encounter explore feed guide-unlock guides link live live-view local lock-help main offline operator passphrase pending people polls profile-items qr qr-series reach recovery relay-settings remote-lock reviews service-invite service-status session session-lock storage store talk tools translations unlock-settings unlock-support vault verification views web-links writing'
    .split(' ')
    .map((name) => 'app/' + name + '.js'),
  'vendor/qrcodegen.js',
  'vendor/jsQR.js',
]
const urls = new Set(paths.map((path) => new URL(path, scope).href))
async function save() {
  const cache = await caches.open(cacheName)
  await cache.addAll(
    [...urls].map(
      (url) => new Request(url, { cache: 'reload', redirect: 'error', credentials: 'omit' }),
    ),
  )
}
self.addEventListener('install', (event) => event.waitUntil(save()))
// Only answer questions about the fixed public bundle. Never accept a URL,
// history, user identifier or cache name from the caller.
self.addEventListener('message', (event) => {
  const reply = event.ports[0]
  if (
    !reply ||
    !['302.check', '302.repair'].includes(event.data) ||
    !event.source?.url.startsWith(scope)
  )
    return
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(cacheName)
        const keys = new Set((await cache.keys()).map((r) => r.url))
        const missing = [...urls].some((url) => !keys.has(url))
        if (
          missing &&
          event.data === '302.repair' &&
          !self.registration.waiting &&
          !self.registration.installing
        ) {
          await save()
          reply.postMessage({ complete: true, version, alerts: true })
        } else reply.postMessage({ complete: !missing, version, alerts: true })
      } catch {
        reply.postMessage({ error: true })
      } finally {
        reply.close()
      }
    })(),
  )
})
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        const previous = /^302-shell-\d+@/.test(name) && name.slice(name.indexOf('@') + 1) === scope
        const legacy = new URL(scope).pathname === '/' && /^302-shell-\d+$/.test(name)
        if ((previous || legacy) && name !== cacheName) await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  url.hash = ''
  if (!urls.has(url.href)) return
  event.respondWith(
    caches
      .open(cacheName)
      .then((cache) => cache.match(url.href))
      .then((hit) => hit || fetch(request)),
  )
})

// The push provider gets no message body. Ignore any unexpected data too.
// This worker never reads a profile, fetches mail or accepts a destination.
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('302.social', {
      body: 'New activity in Messages.',
      icon: new URL('art/icon192.png', scope).href,
      tag: '302-inbox',
    }),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window' })
      const app = windows.find((client) => {
        const url = new URL(client.url)
        url.hash = ''
        url.search = ''
        return url.href === scope || url.href === new URL('index.html', scope).href
      })
      if (app) {
        await app.focus()
        app.postMessage('302.inbox')
      } else await self.clients.openWindow(new URL('#messages', scope).href)
    })(),
  )
})
