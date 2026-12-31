// SPDX-License-Identifier: AGPL-3.0-only
// Bump this name when shipping the site. Only a complete bundle can take over.
const version = '302-shell-128'
const scope = self.registration.scope
const cacheName = version + '@' + scope
const paths = [
  './',
  'index.html',
  'mock/',
  'mock/index.html',
  'guide.html',
  'debug/',
  'debug/index.html',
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
  ...'agreements alerts approval audience author bonds call changes channel codec content content-channel connection consensus delivery device-inbox device-return devices encounter envelope events extensions fields history links live locks mail media membership nearby network network-file pairing qr-parts reach receipts relay-access relay-view rendezvous review routes sharing statement tools transfer translations words'
    .split(' ')
    .map((name) => 'protocol/' + name + '.js'),
  ...'access-methods account activity alerts attachments audience authors bond-invites calls call-view capture carrier chat-find compare consensus conversations demo device-names device-state device-sync device-unlock devices delivery-help delivery-report diagnostic-channel diagnostics discovery dom drafts edition encounter explore feed friends guide-search guide-unlock guides inbox inbox-service inbox-transport inbox-view known link live live-view local lock-help main message-delivery message-inbox nearby offline operator passphrase pending people pet-album pet-photos photo-transfer polls portrait-crop portraits presence presets public-photos profile-items profile-photo qr qr-series reach reactions recovery relay-settings remote-lock reviews scan service-invite service-status session session-lock stickers storage store talk tools translations troubleshoot unlock-settings unlock-support vault verification views visibility privacy web-links writing'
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
self.addEventListener('install', (event) => event.waitUntil(save().then(() => self.skipWaiting())))

// A navigation always gets the current release. Windows already running can
// still load their own scripts, dictionaries and other assets. The browser can
// stop a worker between requests, so keep the assignments across restarts.
// This record holds only opaque window IDs and cache names, never page URLs.
const registry = '302-open-windows@' + scope
const registryKey = new URL('.302-open-windows', scope).href
const ours = (name) =>
  (/^302-shell-\d+@/.test(name) && name.slice(name.indexOf('@') + 1) === scope) ||
  (new URL(scope).pathname === '/' && /^302-shell-\d+$/.test(name))
let assignments, pruning

async function readRegistry() {
  // Missing or damaged housekeeping data must not prevent the app from loading.
  try {
    const entry = await caches.match(registryKey, { cacheName: registry })
    if (entry) {
      const { active, windows } = await entry.json()
      return {
        active,
        windows: new Map(windows.filter(([, name]) => typeof name === 'string' && ours(name))),
      }
    }
  } catch {}
  return { windows: new Map() }
}
const windowsInUse = () => (assignments ??= readRegistry().then((record) => record.windows))
async function remember(windows) {
  const cache = await caches.open(registry)
  const data = JSON.stringify({ active: cacheName, windows: [...windows] })
  await cache.put(registryKey, new Response(data))
}
async function removeUnused(windows, previous) {
  const keep = new Set([cacheName, ...windows.values()])
  // A new worker might already be saving another release. Only consider
  // caches that were known to be retired when this operation began.
  for (const name of new Set(previous)) {
    if (ours(name) && !keep.has(name)) await caches.delete(name)
  }
}
async function activate() {
  const { active, windows } = await readRegistry()
  const older = (await caches.keys()).filter((name) => ours(name) && name !== cacheName)
  // Before release 82 the active bundle preceded any waiting downloads.
  const previous = older.includes(active) ? active : older[0]
  const retained = new Map()
  if (previous) {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of clients) {
      if (!client.url.startsWith(scope)) continue
      const name = windows.get(client.id)
      retained.set(client.id, older.includes(name) ? name : previous)
    }
  }
  assignments = Promise.resolve(retained)
  await remember(retained)
  await self.clients.claim()
  await removeUnused(retained, older)
}
self.addEventListener('activate', (event) => event.waitUntil(activate()))

// Reclaim a retired release when the last page using it has gone away.
async function prune() {
  const windows = await windowsInUse()
  if (!windows.size || self.registration.installing || self.registration.waiting) return
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const live = new Set(clients.map((client) => client.id))
  const remaining = new Map([...windows].filter(([id]) => live.has(id)))
  if (remaining.size === windows.size) return
  await remember(remaining)
  assignments = Promise.resolve(remaining)
  await removeUnused(remaining, windows.values())
}
function pruneOnce() {
  return (pruning ??= prune().finally(() => {
    pruning = null
  }))
}

// Only answer questions about the fixed public bundle. Never accept a URL,
// history, user identifier or cache name from the caller.
self.addEventListener('message', (event) => {
  const reply = event.ports[0]
  if (
    !reply ||
    !['302.check', '302.repair', '302.release'].includes(event.data) ||
    !event.source?.url.startsWith(scope)
  )
    return
  event.waitUntil(
    (async () => {
      try {
        if (event.data === '302.release') {
          await pruneOnce()
          const name = (await windowsInUse()).get(event.source.id)
          reply.postMessage({ version, outdated: !!name && name !== cacheName })
          return
        }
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
self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  url.hash = ''
  const navigation = request.mode === 'navigate'
  // A shared or bookmarked address can carry tracking parameters. These are
  // static pages, so the same file answers with or without them.
  if (navigation) url.search = ''
  if (!urls.has(url.href)) return
  if (navigation) event.waitUntil(pruneOnce())
  event.respondWith(
    (async () => {
      const previous = !navigation && event.clientId && (await windowsInUse()).get(event.clientId)
      const name = previous || cacheName
      const hit = await caches.match(url.href, { cacheName: name })
      if (hit) return hit
      if (previous) {
        const current = await caches.match(url.href, { cacheName })
        if (current) return current
      }
      return fetch(request)
    })(),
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
