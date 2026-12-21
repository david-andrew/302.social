// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './browser.mjs'
import { tab, connect, transfer, phrase } from './flows.mjs'

async function prepare(p) {
  await p.wait('Boolean(navigator.serviceWorker.controller)')
  await p.button('Account and settings')
  await p.button('Use offline')
  await p.has('Ready offline.', 'dialog .notice')
}
async function disconnect(p) {
  await p.send('Network.enable')
  await p.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  })
  await p.go('/index.html')
  await p.fill('password', phrase)
  await p.button('Unlock')
  await p.ready()
}
test('offline readiness notices a missing file and restores the public bundle without clearing the profile', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.enroll('Robin')
  await a.size(375, 800)
  await prepare(a)
  await a.snap('offline')
  await a.js('caches.open("302-unrelated").then(()=>true)')
  const keys = await a.js(
    '(' +
      async function () {
        const key = (await caches.keys()).find((n) => n.startsWith('302-shell-'))
        const cache = await caches.open(key)
        const paths = (await cache.keys()).map((req) => new URL(req.url).pathname)
        if (!(await cache.delete('words/english.txt'))) throw Error('Missing file')
        return paths
      }.toString() +
      ')()',
  )
  assert.ok(keys.includes('/guide.html') && keys.includes('/app/offline.js'))
  assert.ok(!keys.some((k) => k.includes('/v1/') || k.includes('.302backup')))
  await a.button('Check again')
  await a.has('Offline files are missing', 'dialog')
  await a.button('Save offline files again')
  await a.has('Ready offline.', 'dialog .notice')
  assert.ok(await a.js('caches.has("302-unrelated")'))
  await a.closeModal()
  await disconnect(a)
  await a.button('Link up')
  await a.button('Get ready to meet offline')
  await a.has('Ready offline.', 'dialog .notice')
  await a.button('Open offline exchange')
  await a.packet()
  await a.closeModal()
  await a.go('/guide.html#offline')
  await a.has('Get ready to go offline')
  await a.clean()
})

test('two offline browsers can still meet, compare the saved words and deliver a message', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  const b = await tab(site)
  for (const [p, name] of [
    [a, 'Meg'],
    [b, 'Sid'],
  ]) {
    await p.enroll(name)
    await prepare(p)
    await p.closeModal()
    await disconnect(p)
    await p.button('Profile')
    await p.wait('document.querySelectorAll(".wordList b").length===8')
    await p.button('Home')
  }
  await connect(a, b)
  await a.button('Messages')
  await a.button('Message')
  await a.fill('text', 'Meet by the old oak')
  await a.button('Send message')
  await a.has('Meet by the old oak', '.bubbles')
  await a.closeModal()
  await transfer(a, b)
  await b.button('Messages')
  await b.click('.openChat')
  await b.has('Meet by the old oak', '.bubbles')
  await a.clean()
  await b.clean()
})
