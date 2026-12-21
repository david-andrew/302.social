// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { fixture } from './browser.mjs'
import { tab, scanFrom, connect } from './flows.mjs'
import { deviceMenu, pair } from './pair.mjs'

const series = '.qrFrame canvas'
const reduce = (p) =>
  p.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
async function frames(a) {
  await a.wait('!!document.querySelector("dialog .qrChoice > button")')
  await a.click('dialog .qrChoice > button')
  await a.has('Code 1 of ', 'dialog')
  await a.has('Play', '.qrControls')
  return a.js('Number(document.querySelector(".qrSteps b").textContent.split(" ").pop())')
}
async function update(b, a) {
  const image = await a.js('document.querySelector(".qrFrame canvas").toDataURL()')
  await b.js('changeFrame(' + JSON.stringify(image) + ')')
}
async function rest(a, b, total, have = 1) {
  for (let index = have; index < total; index++) {
    await b.has('Scanned ' + index + ' of ' + total, 'dialog .qrProgress:not([hidden])')
    await a.button('Next code')
    await update(b, a)
  }
}
async function goOffline(p) {
  await p.wait('!!navigator.serviceWorker.controller')
  await p.send('Network.enable')
  await p.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  })
}

test('offline cameras assemble a long update from the middle, keep a partial scan out of history and still require both confirmations', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Kim')
  await b.enroll('Lee')
  await a.size(360, 760)
  await b.size(360, 760)
  await reduce(a)
  await goOffline(a)
  await goOffline(b)
  await a.button('Write a public post')
  await a.fill('text', 'Offline in the park ' + randomBytes(1450).toString('base64url'))
  await a.button('Post publicly')
  await a.has('Offline in the park', 'main')
  await a.button('Link up')
  const text = await a.packet()
  assert.ok(text.length > 2200)
  const n = await frames(a)
  assert.ok(n >= 7)
  await a.button('Next code')
  await a.snap('qr-show')
  await scanFrom(b, a, series)
  await b.button('Link up')
  await b.offline()
  await b.has('Scanned 1 of ' + n, 'dialog .qrProgress')
  await b.has('Waiting for code 1', 'dialog .qrProgress')
  assert.equal(
    await b.js(
      'document.querySelector(".qrProgress").getBoundingClientRect().bottom <= document.querySelector("dialog").getBoundingClientRect().bottom + 1',
    ),
    true,
  )
  await b.snap('qr-receive')
  await b.button('Start scan again')
  await b.has('Scanned 1 of ' + n, 'dialog .qrProgress:not([hidden])')
  assert.equal(await b.js('document.querySelector("dialog").innerText.includes("Kim")'), false)
  const before = await b.packet()
  const { readTransferText } = await import('../docs/protocol/transfer.js')
  assert.equal((await readTransferText(before)).net.people.size, 1)
  await rest(a, b, n)
  await b.has('Is this who you met?', 'dialog')
  await b.has('Kim', 'dialog')
  assert.equal(await b.js('document.querySelectorAll(".done").length'), 0)
  await b.button('We’re together · Confirm')
  await b.has('Waiting for Kim', 'dialog')
  await a.accept(await b.packet())
  await a.button('We’re together · Confirm')
  await a.has('Check both screens', 'dialog h2')
  await a.has('If Lee is still waiting', 'dialog')
  await a.has('Save file for Lee', 'dialog')
  await a.wait('!!document.querySelector("dialog .packetCode .qrChoice button")')
  assert.match(
    await a.js('document.querySelector("dialog .qrChoice > button").textContent'),
    /^Show \d+ codes$/,
  )
  assert.equal(
    await a.js(
      'document.querySelectorAll("dialog .done,dialog video,dialog [name=theirs]").length',
    ),
    0,
  )
  assert.ok(
    await a.js(
      'document.querySelector("dialog .packetCode button svg").getBoundingClientRect().width <= 24',
    ),
    'the shortcut icon cannot be mistaken for a scannable code',
  )
  assert.ok(
    await a.js(`document.querySelector("dialog .exchange").compareDocumentPosition(
      [...document.querySelectorAll("dialog button")].find(b=>b.textContent.trim()==="Both screens are ready")
    ) & Node.DOCUMENT_POSITION_FOLLOWING`),
    'the return code comes before the final step, even though this phone is already linked',
  )
  await a.snap('last-code')
  await b.accept(await a.packet())
  await b.has('You’re linked!', 'dialog h2')
  assert.equal(await b.js('document.querySelectorAll("dialog .exchange").length'), 0)
  await a.button('Both screens are ready')
  await a.has('You’re linked!', 'dialog h2')
  await a.snap('met-both')
  await b.closeModal()
  await a.closeModal()
  await b.wait('videoTracks.every(t=>t.readyState==="ended")')
  await b.has('Offline in the park', 'main article')
  await a.clean()
  await b.clean()
})
test('a linked device takes a private draft through its own camera screen without publishing it', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Kit')
  await pair(a, b)
  await reduce(a)
  await a.button('Write a public post')
  await a.fill('text', 'Only a draft on two devices')
  await a.button('Save draft')
  await a.wait('!document.querySelector("dialog[open]")')
  await deviceMenu(a)
  await a.button('Send update')
  await a.button('Prepare update')
  await a.has('Update ready', 'dialog')
  const n = await frames(a)
  await scanFrom(b, a, series)
  await b.button('Link up')
  await b.offline()
  await b.has('Use the scan option for this kind', 'dialog .qrProgress')
  await b.closeModal()
  await deviceMenu(b)
  await b.button('Receive private update')
  await b.button('Scan private update')
  await rest(a, b, n)
  await b.has('Devices synced', 'dialog')
  await b.closeModal()
  await b.button('Drafts')
  await b.has('Only a draft on two devices', 'dialog')
  assert.equal(await b.js('document.querySelectorAll("article[data-post]").length'), 0)
  await a.clean()
  await b.clean()
})
test('an encrypted conversation can use automatic playback, manual controls and a direct camera import', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Amal')
  await b.enroll('Roy')
  await connect(a, b)
  await a.button('Messages')
  await a.button('Message')
  await a.fill('text', 'Meet me at the east gate')
  await a.button('Save to chat')
  await a.has('Meet me at the east gate', 'dialog .bubbles')
  await a.button('Send via another app')
  await a.button('Prepare encrypted update')
  await a.has('Encrypted update ready', 'dialog')
  await a.js('document.querySelector(".qrChoice").closest("details").open=true')
  await a.click('dialog .qrChoice > button')
  await a.has('Code 2 of ', '.qrSteps')
  await a.button('Pause')
  await a.button('Previous code')
  await a.has('Code 1 of ', '.qrSteps')
  await a.has('Play', '.qrControls')
  const n = await a.js('Number(document.querySelector(".qrSteps b").textContent.split(" ").pop())')
  await scanFrom(b, a, series)
  await b.button('Messages')
  await b.button('Open encrypted update')
  await b.button('Scan encrypted code')
  await rest(a, b, n)
  await b.has('Meet me at the east gate', 'dialog .bubbles')
  assert.equal(await b.js('document.querySelectorAll(".messageLine").length'), 1)
  await b.closeModal()
  await b.wait('videoTracks.every(t=>t.readyState==="ended")')
  await a.clean()
  await b.clean()
})
