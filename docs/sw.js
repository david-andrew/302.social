// SPDX-License-Identifier: AGPL-3.0-only
// Bump this name when shipping the site. An update waits until active tabs have closed.
const version = '302-shell-28'
const paths = [
  './',
  'index.html',
  'mock/',
  'mock/index.html',
  'art/hello.svg',
  'guide.html',
  'verify.html',
  'source.html',
  'AGPL-3.0-only.txt',
  'protocol/MPL-2.0.txt',
  'protocol/CC0-1.0.txt',
  'protocol/revision.txt',
  'vendor/credits.txt',
  'vendor/eff-large-wordlist.txt',
  'manifest.webmanifest',
  'style.css',
  'fonts/dm-sans.woff2',
  'fonts/space-grotesk.woff2',
  'art/icons.svg',
  'art/icon.svg',
  'art/icon192.png',
  'art/icon512.png',
  ...Array.from({ length: 11 }, (_, i) => 'art/p' + (i + 1) + '.jpg'),
  ...[4, 6, 8, 11].map((i) => 'art/scene' + i + '.jpg'),
  'protocol/protocol.md',
  'protocol/vectors.json',
  'protocol/comparison.json',
  'protocol/meetings.txt',
  ...'LICENSE english spanish french italian portuguese czech japanese korean chinese_simplified chinese_traditional'
    .split(' ')
    .map((name) => 'words/' + name + '.txt'),
  ...'approval audience author call changes channel codec consensus delivery device-return devices encounter envelope events extensions fields history links live mail membership network pairing reach rendezvous review routes statement tools transfer translations words'
    .split(' ')
    .map((name) => 'protocol/' + name + '.js'),
  ...'account activity audience authors calls call-view carrier compare consensus conversations demo device-state devices discovery dom encounter explore feed guides link live live-view local main passphrase pending people polls qr reach recovery reviews session storage store talk tools translations vault verification views'
    .split(' ')
    .map((name) => 'app/' + name + '.js'),
  'vendor/qrcodegen.js',
  'vendor/jsQR.js',
]
const urls = new Set(paths.map((path) => new URL(path, self.registration.scope).href))
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      await cache.addAll(
        [...urls].map((url) => new Request(url, { cache: 'reload', redirect: 'error' })),
      )
    })(),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith('302-') && name !== version) await caches.delete(name)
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
      .open(version)
      .then((cache) => cache.match(url.href))
      .then((hit) => hit || fetch(request)),
  )
})
