// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { fixture } from './browser.mjs'
import { tab, scanFrom, connect, introduce, phrase } from './flows.mjs'
import { deviceMenu, pair } from './pair.mjs'

const series = '.qrFrame canvas'
const reduce = (p) =>
  p.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
async function frames(a) {
  await a.js(
    '(()=>{const d=document.querySelector("dialog .qrChoice");if(d?.closest("details"))d.closest("details").open=true})()',
  )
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

test('on small screens two cameras can link a device without a service or a file', async (t) => {
  const site = await fixture(t)
  const a = await tab(site, { width: 375, height: 740 })
  const b = await tab(site, { width: 320, height: 640 })
  await a.enroll('June')
  await b.js('window.savedRtc=window.RTCPeerConnection;window.RTCPeerConnection=undefined')
  await reduce(a)
  await b.button('I have a profile')
  await b.button('Link this device')
  const visible = async (p, selector) =>
    p.js(`(() => {
    const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
    const frame = document.querySelector('dialog[open]').getBoundingClientRect()
    return box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1 &&
      box.left >= 0 && box.right <= innerWidth && box.width > 0
  })()`)
  await b.has('Compare words', 'dialog')
  await b.js('window.RTCPeerConnection=window.savedRtc;true')
  assert.ok(await visible(b, '.pairJump'))
  assert.ok(await visible(b, '.exchange canvas'))
  assert.equal(
    await b.js('!!document.querySelector("dialog .comparison, dialog .deviceInput")'),
    false,
  )
  const request = await b.js('document.querySelector("[name=deviceCode]").value')
  await b.snap('pair-first')
  await scanFrom(a, b, '.exchange canvas')
  await deviceMenu(a)
  await a.button('Add device')
  await a.has('Check both screens', 'dialog')
  await b.button('Compare words')
  await b.wait(
    'document.activeElement.matches(".comparison") && document.querySelectorAll(".wordList b").length===8',
  )
  assert.ok(await visible(b, '.wordList'))
  await b.snap('pair-compare')
  assert.ok(await visible(b, '.deviceScanner button'))
  assert.equal(await b.js('!!document.querySelector("dialog .exchange")'), false)
  await b.click('.wordList button')
  await b.button('Show my code again')
  assert.equal(await b.js('document.querySelector("[name=deviceCode]").value'), request)
  await b.button('Compare words')
  await b.wait('document.querySelector(".wordList button")?.ariaPressed==="true"')
  const words = (p) => p.js('[...document.querySelectorAll(".wordList b")].map(b=>b.textContent)')
  const first = await words(b)
  assert.deepEqual(await words(a), first)
  await a.snap('pair-approve')
  assert.ok(await visible(a, '.pairMatch'))
  await a.button('All eight words match')
  await a.snap('pair-approve-form')
  await a.button('Check words again')
  await a.wait('document.querySelectorAll(".wordList b").length===8')
  assert.deepEqual(await words(a), first)
  await a.click('.wordAlternate summary')
  await a.button('All five groups match')
  await a.fill('label', 'My tablet')
  await a.fill('currentPassword', phrase)
  await a.button('Approve my device')
  await a.has('Open this approval', 'dialog')
  await a.snap('pair-approval')
  const n = await frames(a)
  await scanFrom(b, a, series)
  await b.button('Scan approval')
  await b.has('Scanned 1 of ' + n, 'dialog .qrProgress:not([hidden])')
  await b.button('Connect online')
  await b.wait('videoTracks.length && videoTracks.every(t=>t.readyState==="ended")')
  await b.has('Receive directly', 'dialog')
  await b.button('Use a code or file instead')
  await b.wait('document.querySelectorAll(".wordList b").length===8')
  assert.deepEqual(await words(b), first)
  await b.button('Scan approval')
  await rest(a, b, n)
  await b.has('Is this your profile?', 'dialog')
  await b.snap('pair-final')
  await b.wait('videoTracks.every(t=>t.readyState==="ended")')
  await a.button('Compare new words')
  await a.wait(
    'document.activeElement.matches(".comparison") && document.querySelectorAll(".wordList b").length===8',
  )
  assert.ok(await visible(a, '.wordList'))
  await a.snap('pair-verified')
  await a.button('Show approval again')
  await a.button('Compare new words')
  await a.wait('document.querySelectorAll(".wordList b").length===8')
  assert.notDeepEqual(await words(b), first)
  assert.deepEqual(await words(b), await words(a))
  assert.ok(await visible(b, '.pairMatch'))
  await b.button('All eight words match')
  await b.snap('pair-final-form')
  await b.button('Check words again')
  await b.wait('document.querySelectorAll(".wordList b").length===8')
  assert.deepEqual(await words(b), await words(a))
  await b.button('All eight words match')
  await b.fill('password', phrase)
  await b.button('Finish linking')
  await b.ready()
  await a.button('Done')
  await a.has('My tablet', 'dialog')
  await a.clean()
  await b.clean()
})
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
  await a.button('Write a post')
  await a.fill('text', 'Offline in the park ' + randomBytes(1450).toString('base64url'))
  await a.button('Post publicly')
  await a.has('Offline in the park', 'main')
  await introduce(a, b)
  await a.match()
  const text = await a.packet()
  assert.ok(text.length > 2200)
  const n = await frames(a)
  assert.ok(n >= 7)
  await a.button('Next code')
  await a.snap('qr-show')
  await scanFrom(b, a, series)
  await b.match()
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
  const before = await b.packet()
  const { readTransferText } = await import('../docs/protocol/transfer.js')
  assert.equal((await readTransferText(before)).net.people.size, 1)
  await rest(a, b, n)
  await b.has('Waiting for Kim', 'dialog h2')
  await b.has('Finish before', 'dialog')
  await a.accept(await b.packet())
  await a.has('Check both screens', 'dialog h2')
  await a.has('If Lee is still waiting', 'dialog')
  await a.has('Save file for Lee', 'dialog')
  await a.click('dialog .packetCode summary')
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
  await a.button('Write a post')
  await a.fill('text', 'Only a draft on two devices')
  await a.click('dialog .writingActions summary')
  await a.button('Save draft')
  await a.wait('!document.querySelector("dialog[open]")')
  await deviceMenu(a)
  await a.button('Send update')
  await a.button('Prepare update')
  await a.has('Update ready', 'dialog')
  const n = await frames(a)
  await scanFrom(b, a, series)
  await b.button('Link up')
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
  await b.button('Open a message file or code')
  await b.button('Scan encrypted code')
  await rest(a, b, n)
  await b.has('Meet me at the east gate', 'dialog .bubbles')
  assert.equal(await b.js('document.querySelectorAll(".messageLine").length'), 1)
  await b.closeModal()
  await b.wait('videoTracks.every(t=>t.readyState==="ended")')
  await a.clean()
  await b.clean()
})

test('the built-in reader decodes version 23 at its native module size', async (t) => {
  const p = await tab(await fixture(t))
  const result = await p.js(`(async()=>{
 const {qr}=await import('/app/qr.js')
 await import('/vendor/jsQR.js')
 const text='llap:near:1:'+'a'.repeat(1050)
 const canvas=qr(text,'sample')
 const w=canvas.width
 return [w,jsQR(canvas.getContext('2d').getImageData(0,0,w,w).data,w,w)?.data===text]
 })()`)
  assert.deepEqual(result, [(23 * 4 + 17 + 8) * 5, true])
})
