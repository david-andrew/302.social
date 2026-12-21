// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { fixture } from './browser.mjs'
import { tab, connect, transfer, phrase } from './flows.mjs'
import { serve } from '../server.mjs'
import { demoTarget } from '../docs/app/offline.js'

test('the live site uses the isolated demo while offline and independent sites keep a local one', () => {
  for (const origin of ['https://302.social', 'https://www.302.social']) {
    assert.equal(demoTarget(origin, true), 'https://mock.302.social/')
    assert.equal(demoTarget(origin, false), 'mock/')
  }
  for (const origin of ['http://127.0.0.1:3020', 'https://example.org', 'https://mock.302.social'])
    assert.equal(demoTarget(origin, true), 'mock/')
})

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
  for (const path of await readdir(new URL('../docs/', import.meta.url), { recursive: true })) {
    if (path.endsWith('.js')) assert.ok(keys.includes('/' + path.replaceAll('\\', '/')), path)
  }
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
  await a.go('/source.html')
  const missing = await a.js(`(async () => {
    const links = new Set([...document.querySelectorAll('main a[href]')]
      .filter(link => link.origin === location.origin).map(link => link.href))
    const missing = []
    for (const url of links) {
      const response = await fetch(url)
      if (!response.ok || !(await response.text()).trim()) missing.push(url)
    }
    return missing
  })()`)
  assert.deepEqual(missing, [])
  await a.click('a[href="vendor/jsQR-license.txt"]')
  await a.has('Apache License')
  await a.clean()
})

test('a saved homepage explains an available update and keeps a signup in progress', async (t) => {
  const worker = await readFile(new URL('../docs/sw.js', import.meta.url), 'utf8')
  let version = '302-shell-10005'
  const site = await fixture(t, (req, res) => {
    if (req.url !== '/sw.js') return serve(req, res)
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' })
    res.end(worker.replace(/302-shell-\d+/, version))
  })
  const a = await tab(site)
  await a.wait('Boolean(navigator.serviceWorker.controller)')
  assert.equal(await a.js('!!document.querySelector(".updateHint")'), false)
  await a.button('Create a profile')
  await a.fill('name', 'Quinn')
  version = '302-shell-10006'
  await a.js('navigator.serviceWorker.ready.then(reg=>reg.update()).then(()=>true)')
  await a.has('A new version is ready', '.updateHint')
  assert.equal(await a.js('document.querySelector("dialog[open] [name=name]").value'), 'Quinn')
  await a.closeModal()
  await a.has('close all 302.social tabs', 'main')
  const b = await tab(site, { context: a.context })
  await b.has('A new version is ready', '.updateHint')
  await b.close()
  await a.close()
  const c = await tab(site, { context: a.context })
  await c.wait('Boolean(navigator.serviceWorker.controller)')
  await c.wait('caches.keys().then(names=>!names.some(name=>name.startsWith("302-shell-10005@")))')
  assert.equal(await c.js('!!document.querySelector(".updateHint")'), false)
  await c.clean()
})

test('the worker source stays readable offline without holding back an update after the last tab closes', async (t) => {
  const worker = await readFile(new URL('../docs/sw.js', import.meta.url), 'utf8')
  let version = '302-shell-10001'
  const site = await fixture(t, (req, res) => {
    if (req.url !== '/sw.js') return serve(req, res)
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' })
    res.end(worker.replace(/302-shell-\d+/, version))
  })
  const a = await tab(site)
  await a.enroll('Linden')
  await a.wait('Boolean(navigator.serviceWorker.controller)')
  const source = 'fetch("/sw.js").then(response=>response.text())'
  assert.ok((await a.js(source)).includes(version))
  version = '302-shell-10002'
  await a.js('navigator.serviceWorker.ready.then(reg=>reg.update()).then(()=>true)')
  await a.wait('navigator.serviceWorker.ready.then(reg=>reg.waiting?.state==="installed")')
  assert.ok((await a.js(source)).includes('302-shell-10001'))
  await a.close()
  const b = await tab(site, { context: a.context })
  await b.wait('Boolean(navigator.serviceWorker.controller)')
  await b.wait('caches.keys().then(names=>!names.some(name=>name.startsWith("302-shell-10001@")))')
  await disconnect(b)
  assert.ok((await b.js(source)).includes(version))
  await b.clean()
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
  await a.button('Save to chat')
  await a.has('Meet by the old oak', '.bubbles')
  await a.closeModal()
  await transfer(a, b)
  await b.button('Messages')
  await b.click('.openChat')
  await b.has('Meet by the old oak', '.bubbles')
  await a.clean()
  await b.clean()
})
