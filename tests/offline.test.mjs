// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { fixture } from './browser.mjs'
import { tab, connect, transfer, phrase } from './flows.mjs'
import { serve } from '../server.mjs'
import { release as currentRelease } from '../docs/app/diagnostics.js'
import { demoTarget } from '../docs/app/offline.js'

test('the live site uses the isolated demo while offline and independent sites keep a local one', () => {
  for (const origin of ['https://302.social', 'https://www.302.social']) {
    assert.equal(demoTarget(origin, true), 'https://mock.302.social/')
    assert.equal(demoTarget(origin, false), 'mock/')
  }
  for (const origin of ['http://127.0.0.1:3020', 'https://example.org', 'https://mock.302.social'])
    assert.equal(demoTarget(origin, true), 'mock/')
})

test('the version displayed in Settings matches the shipped worker', async () => {
  const worker = await readFile(new URL('../docs/sw.js', import.meta.url), 'utf8')
  assert.equal(worker.match(/const version = '302-shell-(\d+)'/)[1], String(currentRelease))
})

async function prepare(p) {
  await p.wait('Boolean(navigator.serviceWorker.controller)')
  await p.button('Account and settings')
  await p.button('Offline copy')
  await state(p, 'ready')
}
const state = (p, value) =>
  p.wait('document.querySelector("dialog .offlineState")?.dataset.state===' + JSON.stringify(value))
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
  await state(a, 'missing')
  await a.click('dialog .offlineState .i-Download')
  await state(a, 'ready')
  // Removing all saved app files is different from clearing site data.
  await a.js(`caches.keys().then(names=>Promise.all(names
    .filter(name=>name.startsWith('302-shell-') || name.startsWith('302-open-windows@'))
    .map(name=>caches.delete(name))))`)
  await a.button('Check again')
  await state(a, 'missing')
  await a.click('dialog .offlineState .i-Download')
  await state(a, 'ready')
  assert.ok(await a.js('caches.has("302-unrelated")'))
  await a.closeModal()
  await disconnect(a)
  await a.button('Account and settings')
  await a.click('.settingsMore:has(.appUpdates) > summary')
  await a.has('Version ' + currentRelease, '.versionRow')
  await a.button('Check for updates')
  await a.has('Connect to check for updates', '.appUpdates')
  await a.closeModal()
  await a.button('Link up')
  await a.has('You’re offline', 'dialog .meetingStatus')
  assert.match(await a.code(), /^llap:meet:1:/)
  await a.closeModal()
  await prepare(a)
  await a.closeModal()
  await a.go('/guide.html#offline')
  await a.wait('document.querySelector("#offline").checkVisibility()')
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

const line = '.offlineNotice:not([hidden])'
test('a first visit that only reaches the landing page leaves the app usable without a connection', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.wait('Boolean(navigator.serviceWorker.controller)')
  await a.send('Network.enable')
  await a.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  })
  // Shared links often carry tracking parameters.
  await a.go('/?utm_source=chat')
  await a.enroll('Rowan')
  await a.ready()
  // A forced reload has no controller even though everything is saved.
  await a.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  })
  await a.send('Page.reload', { ignoreCache: true })
  await a.wait('!!document.querySelector("[name=password]")')
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.ready()
  assert.equal(await a.js('!!navigator.serviceWorker.controller'), false)
  await a.button('Account and settings')
  await a.click('.settingsMore:has(.appUpdates) > summary')
  await a.has('Version ' + currentRelease, '.versionRow')
  await a.button('Check for updates')
  await a.has('using the latest version', '.appUpdates')
  await a.button('Offline copy')
  await state(a, 'ready')
  assert.equal(await a.js(`!!document.querySelector(${JSON.stringify(line)})`), false)
  await a.clean()
})

test('a first download that fails part-way is mentioned once on Home and can be retried there', async (t) => {
  let broken = true
  const site = await fixture(t, (req, res) => {
    if (broken && req.url === '/art/icon512.png') return res.writeHead(503).end()
    return serve(req, res)
  })
  const a = await tab(site, { width: 375, height: 800 })
  await a.enroll('Marlow')
  await a.wait(`!!document.querySelector(${JSON.stringify(line)})`)
  assert.equal(await a.js('!!navigator.serviceWorker.controller'), false)
  assert.equal(await a.js('!!document.querySelector("dialog[open]")'), false)
  await a.snap('offline-not-ready')
  await a.click('.offlineNotice .i-Download')
  await a.wait('!!document.querySelector(".toast.problem")')
  await a.js('document.querySelector(".toast").click()')
  assert.ok(await a.js(`!!document.querySelector(${JSON.stringify(line)})`))
  await a.button('Account and settings')
  await a.button('Offline copy')
  await state(a, 'missing')
  await a.closeModal()
  broken = false
  await a.click('.offlineNotice .i-Download')
  await a.wait('Boolean(navigator.serviceWorker.controller)')
  await a.wait(`!document.querySelector(${JSON.stringify(line)})`)
  await prepare(a)
  await a.closeModal()
  await disconnect(a)
  // Never warn about something that can't be fixed while disconnected.
  await a.js('Object.defineProperty(navigator,"onLine",{value:false})&&true')
  await a.js('caches.keys().then(names=>caches.delete(names.find(n=>n.startsWith("302-shell-"))))')
  await a.button('Account and settings')
  await a.button('Offline copy')
  await state(a, 'missing')
  await a.closeModal()
  assert.equal(await a.js(`!!document.querySelector(${JSON.stringify(line)})`), false)
})

test('a returning connection finishes the copy by itself', async (t) => {
  let broken = true
  const site = await fixture(t, (req, res) => {
    if (broken && req.url === '/art/icon512.png') return res.writeHead(503).end()
    return serve(req, res)
  })
  const a = await tab(site)
  await a.enroll('Perry')
  await a.wait(`!!document.querySelector(${JSON.stringify(line)})`)
  broken = false
  await a.js('dispatchEvent(new Event("online"))')
  await a.wait('Boolean(navigator.serviceWorker.controller)')
  await a.wait(`!document.querySelector(${JSON.stringify(line)})`)
})

test('a browser that blocks the saved copy says so once and still works', async (t) => {
  const site = await fixture(t)
  const a = await tab(site, { startPath: '/guide.html' })
  await a.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `ServiceWorkerContainer.prototype.register = async () => {
      throw new DOMException('Storage is blocked', 'SecurityError')
    }`,
  })
  await a.go('/')
  await a.enroll('Tatum')
  await a.wait(`!!document.querySelector(${JSON.stringify(line)})`)
  await a.click('.offlineNotice button:not([hidden])')
  await state(a, 'unavailable')
  await a.clean()
})

async function versions(t, initial) {
  const worker = await readFile(new URL('../docs/sw.js', import.meta.url), 'utf8')
  const account = await readFile(new URL('../docs/app/account.js', import.meta.url), 'utf8')
  const diagnostics = await readFile(new URL('../docs/app/diagnostics.js', import.meta.url), 'utf8')
  const release = { number: initial, incomplete: false, checks: 0 }
  const site = await fixture(t, (req, res) => {
    if (release.incomplete && req.url === '/art/icon512.png') return res.writeHead(503).end()
    if (req.url === '/app/account.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' })
      return res.end(account + '\nwindow.testRelease=' + release.number)
    }
    if (req.url === '/app/diagnostics.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' })
      return res.end(
        diagnostics.replace(
          'const release = ' + currentRelease,
          'const release = ' + release.number,
        ),
      )
    }
    if (req.url !== '/sw.js') return serve(req, res)
    release.checks++
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' })
    res.end(worker.replace(/302-shell-\d+/, '302-shell-' + release.number))
  })
  return { site, release }
}
const source = 'fetch("/sw.js").then(response=>response.text())'
const checkForUpdate = (p) =>
  p.js('navigator.serviceWorker.ready.then(reg=>reg.update()).then(()=>true)')

test('an open signup stays intact as a second window opens the new release', async (t) => {
  const { site, release } = await versions(t, 10005)
  const a = await tab(site)
  await a.wait('Boolean(navigator.serviceWorker.controller)')
  assert.equal(await a.js('!!document.querySelector(".updateHint")'), false)
  await a.button('Create a profile')
  await a.fill('name', 'Quinn')
  release.number++
  await checkForUpdate(a)
  await a.has('A new version is ready', '.updateHint')
  assert.equal(await a.js('document.querySelector("dialog[open] [name=name]").value'), 'Quinn')
  const b = await tab(site, { context: a.context })
  assert.equal(await b.js('testRelease'), 10006)
  assert.equal(await b.js('!!document.querySelector(".updateHint")'), false)
  assert.equal(await a.js('testRelease'), 10005)
  assert.ok((await a.js(source)).includes('302-shell-10005'))
  assert.ok((await b.js(source)).includes('302-shell-10006'))
  await a.closeModal()
  await a.button('Reload this tab')
  await a.wait('window.testRelease===10006')
  await a.wait('caches.keys().then(names=>!names.some(name=>name.startsWith("302-shell-10005@")))')
  assert.equal(await a.js('!!document.querySelector(".updateHint")'), false)
  await a.clean()
  await b.clean()
})

test('update just this tab from Settings while a second tab keeps its form and offline files', async (t) => {
  const { site, release } = await versions(t, 10001)
  const a = await tab(site, { width: 340, height: 740 })
  await a.enroll('Linden')
  await a.wait('Boolean(navigator.serviceWorker.controller)')
  const b = await tab(site, { context: a.context })
  await b.fill('password', 'work in progress')
  await a.button('Account and settings')
  const help = '.settingsMore:has(.appUpdates) > summary'
  assert.equal(await a.js('document.querySelector(".versionRow").checkVisibility()'), false)
  await a.fill('findSetting', 'app version')
  await a.has('Version 10001', 'dialog')
  await a.fill('findSetting', '')
  assert.equal(await a.js('document.querySelectorAll(".settingsMore[open]").length'), 0)
  await a.click(help)
  await a.has('Version 10001', 'dialog')
  await a.snap('app-version')
  const before = release.checks
  await a.button('Check for updates')
  await a.has('using the latest version', 'dialog')
  assert.ok(release.checks > before)
  release.number++
  await a.button('Check for updates')
  await a.has('Version 10002 is ready', '.releaseReady')
  await a.has('Version 10001', '.versionRow')
  await a.snap('app-update-ready')
  // An already downloaded release must not prevent a newer manual check.
  await a.button('Check for updates')
  await a.has('Version 10002 is ready', '.releaseReady')
  await a.wait('!document.querySelector(".versionRow button").disabled')
  await a.button('Reload this tab')
  await a.has('Welcome back', '.gate')
  assert.equal(await a.js('testRelease'), 10002)
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.ready()
  await a.button('Account and settings')
  await a.click(help)
  await a.has('Version 10002', 'dialog')
  await a.fill('findSetting', 'fingerprint')
  await a.has('Remember this device', 'dialog')
  assert.doesNotMatch(await a.js('document.querySelector("dialog").innerText'), /passkey/i)
  assert.equal(await b.js('document.querySelector("[name=password]").value'), 'work in progress')
  await b.has('Reload this tab', '.gate .updateHint')
  assert.ok((await b.js(source)).includes('302-shell-10001'))
  await disconnect(b)
  assert.equal(await b.js('testRelease'), 10002)
  assert.ok((await b.js(source)).includes('302-shell-10002'))
  await b.wait('caches.keys().then(names=>!names.some(name=>name.startsWith("302-shell-10001@")))')
  await a.clean()
  await b.clean()
})

test('an incomplete download leaves the active app usable and the same update can be retried', async (t) => {
  const { site, release } = await versions(t, 10010)
  const a = await tab(site)
  await a.enroll('Reese')
  await a.wait('!!navigator.serviceWorker.controller')
  await a.button('Account and settings')
  release.number++
  release.incomplete = true
  await a.button('Check for updates')
  await a.has('Couldn’t finish checking', 'dialog')
  assert.equal(await a.js('document.querySelector(".releaseReady").hidden'), true)
  assert.ok((await a.js(source)).includes('302-shell-10010'))
  const b = await tab(site, { context: a.context })
  assert.equal(await b.js('testRelease'), 10010)
  await disconnect(b)
  assert.equal(await b.js('testRelease'), 10010)
  await b.close()
  release.incomplete = false
  await a.button('Check for updates')
  await a.has('Version 10011 is ready', '.releaseReady')
  await a.button('Reload this tab')
  await a.has('Welcome back', '.gate')
  assert.equal(await a.js('testRelease'), 10011)
})

test('each window keeps its own release through two upgrades and a worker restart', async (t) => {
  const { site, release } = await versions(t, 10020)
  const a = await tab(site)
  await a.wait('!!navigator.serviceWorker.controller')
  await a.js('caches.open("302-shell-903@"+location.origin+"/another/").then(()=>true)')
  release.number++
  await checkForUpdate(a)
  await a.has('A new version is ready', '.updateHint')
  const b = await tab(site, { context: a.context })
  assert.equal(await b.js('testRelease'), 10021)
  release.number++
  await checkForUpdate(b)
  await b.has('A new version is ready', '.updateHint')
  const c = await tab(site, { context: a.context })
  assert.equal(await c.js('testRelease'), 10022)
  // This fixture has a dedicated, disposable browser process.
  await c.send('ServiceWorker.enable')
  await c.send('ServiceWorker.stopAllWorkers')
  for (const [p, number] of [
    [a, 10020],
    [b, 10021],
    [c, 10022],
  ]) {
    assert.equal(await p.js('testRelease'), number)
    assert.ok((await p.js(source)).includes('302-shell-' + number))
  }
  await b.close()
  await c.go('/index.html')
  await c.wait('caches.keys().then(keys=>!keys.some(n=>n.startsWith("302-shell-10021@")))')
  assert.ok((await a.js(source)).includes('302-shell-10020'))
  assert.equal(await c.js('caches.has("302-shell-903@"+location.origin+"/another/")'), true)
  await c.clean()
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
