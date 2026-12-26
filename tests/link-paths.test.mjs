// SPDX-License-Identifier: AGPL-3.0-only
// Nobody picks how two devices link. Each case here only follows the screen.

import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './browser.mjs'
import { tab, scanFrom, connect, introduce, finish } from './flows.mjs'
import { localOnly, localSite, redirectLocal } from './rendezvous.mjs'

const linkMenu =
  /offline exchange|meet offline|link up offline|both choose|wrong|that’s a meeting code/i
async function goOffline(p) {
  await p.js('window.RTCPeerConnection=undefined')
  await p.wait('!!navigator.serviceWorker.controller')
  await p.send('Network.enable')
  await p.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  })
  await p.wait('navigator.onLine===false')
}
// Stand in for the room service. It opens this device’s room and reports that
// the room of a friend without a connection is empty.
const service = (p) =>
  p.js(
    '(' +
      function () {
        window.lines = []
        window.WebSocket = class {
          readyState = 0
          constructor() {
            setTimeout(() => {
              this.readyState = 1
              this.onopen?.()
            })
          }
          send(line) {
            lines.push(line)
            const [verb, , room] = line.split(' ')
            const reply = { host: 'hosting ' + room, join: 'wait' }[verb]
            if (reply) setTimeout(() => this.onmessage?.({ data: reply }))
          }
          close() {
            this.readyState = 3
          }
        }
      }.toString() +
      ')()',
  )
// An address that never answers, unlike a refusal.
const silence = (p) =>
  p.js('window.WebSocket=class {readyState=0;send(){};close(){this.readyState=3}};true')
const fits = async (p, step) => {
  await p.js(
    'document.querySelectorAll("dialog details").forEach(d=>d.open=true);document.querySelector("dialog").scrollTop=0',
  )
  assert.ok(
    await p.js(
      'document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth && document.documentElement.scrollWidth<=innerWidth',
    ),
    step + ' fits',
  )
  assert.doesNotMatch(await p.js('document.querySelector("dialog").innerText'), linkMenu, step)
  await p.js('document.querySelectorAll("dialog details").forEach(d=>d.open=false)')
}
const status = (p) =>
  p.wait(
    '/take turns scanning|same Wi-Fi/.test(document.querySelector("dialog .meetingStatus")?.innerText)',
  )
const heading = (p, text) => p.has(text, 'dialog h2')
const point = async (from, to, selector) => {
  await from.wait('!!document.querySelector(' + JSON.stringify(selector) + ')')
  const image = await from.js(
    'document.querySelector(' + JSON.stringify(selector) + ').toDataURL()',
  )
  await to.js('changeFrame(' + JSON.stringify(image) + ')')
}
const seesCamera = (p) =>
  p.wait('document.querySelector("dialog video")?.readyState>=2 && !!window.changeFrame')
async function people(t, { width = 360, height = 740, names = ['Ari', 'Blair'] } = {}) {
  const site = await fixture(t)
  const pair = []
  for (const name of names) {
    const p = await tab(site, { width, height })
    await p.enroll(name)
    pair.push(p)
  }
  return pair
}
async function linked(...pages) {
  for (const p of pages) {
    await heading(p, 'You’re linked!')
    await p.closeModal()
    await p.button('My network')
    assert.equal(
      await p.js('document.querySelector("main").innerText.includes("No links yet")'),
      false,
    )
    await p.clean()
  }
}

test('two phones without a connection link by scanning, and no history shows before the words', async (t) => {
  const [a, b] = await people(t)
  await a.button('Write a post')
  await a.fill('text', 'Lanterns by the river')
  await a.button('Post publicly')
  await a.has('Lanterns', 'main')
  for (const p of [a, b]) {
    await goOffline(p)
    await scanFrom(p)
    await p.button('Link up')
    await p.has('You’re offline', 'dialog .meetingStatus')
    await seesCamera(p)
  }
  await a.snap('both-offline-1-scan')
  await point(a, b, '.meetingCode canvas')
  await b.has('Now let Ari scan your code', '.scanWaiting')
  await b.snap('both-offline-2-scanned')
  await point(b, a, '.meetingCode canvas')
  await a.button('They’ve scanned it')
  await b.button('They’ve scanned it')
  assert.deepEqual(await a.words(), await b.words())
  // The code already shown names this person and nothing else.
  await a.click('dialog .meetingOptions > summary')
  const { readInvitation } = await import('../docs/protocol/encounter.js')
  const shown = await a.js(
    '(' +
      async function () {
        await import('/vendor/jsQR.js')
        const code = document.querySelector('dialog .meetingCode canvas')
        const { width, height } = code
        const image = code.getContext('2d').getImageData(0, 0, width, height)
        return globalThis.jsQR(image.data, width, height).data
      }.toString() +
      ')()',
  )
  assert.deepEqual(Object.keys(await readInvitation(shown)).sort(), [
    'box',
    'expires',
    'name',
    'nonce',
    'room',
    'sig',
    'slot',
    'v',
  ])
  for (const p of [a, b])
    assert.equal(await p.js('!!document.querySelector("dialog [name=mine],.packetCode")'), false)
  await a.js('document.querySelector("dialog").scrollTop=0')
  await a.click('dialog .meetingOptions > summary')
  await a.js('document.querySelector("dialog").scrollTop=0')
  await a.snap('both-offline-3-words')
  await a.match()
  await heading(a, 'Take turns scanning')
  assert.equal(await b.js('!!document.querySelector("dialog [name=mine],.packetCode")'), false)
  await b.match()
  await a.snap('both-offline-4-take-turns')
  await seesCamera(b)
  await point(a, b, '.packetCode canvas')
  await heading(b, 'Waiting for Ari')
  await b.has('Finish before', 'dialog')
  await b.snap('both-offline-5-second-scan')
  await point(b, a, '.packetCode canvas')
  await heading(a, 'Check both screens')
  await a.snap('both-offline-6-check-both')
  await point(a, b, '.packetCode canvas')
  await heading(b, 'You’re linked!')
  await b.snap('both-offline-7-linked')
  await a.button('Both screens are ready')
  await linked(a, b)
  await b.button('Home')
  await b.has('Lanterns by the river', 'main')
})

test('a phone with a connection and one without still finish together', async (t) => {
  const [a, b] = await people(t)
  await service(a)
  await goOffline(b)
  for (const p of [a, b]) {
    await scanFrom(p)
    await p.button('Link up')
    await p.code()
    await seesCamera(p)
  }
  assert.equal(await a.js('document.querySelector(".meetingStatus").hidden'), true)
  await status(b)
  await point(a, b, '.meetingCode canvas')
  await b.has('Now let Ari scan your code', '.scanWaiting')
  await point(b, a, '.meetingCode canvas')
  await a.has('Your devices couldn’t connect', 'dialog .meetingStatus')
  assert.ok(await a.js('lines.some(line=>line.startsWith("join llap-meet "))'))
  for (const p of [a, b]) await p.button('They’ve scanned it')
  assert.deepEqual(await a.words(), await b.words())
  await a.match()
  await b.match()
  await finish(a, b)
  await linked(a, b)
})

test('a silent or unreachable connection service hands over to scanning by itself', async (t) => {
  const [a, b] = await people(t)
  await silence(a)
  for (const p of [a, b]) await p.js('window.RTCPeerConnection=undefined')
  for (const p of [a, b]) {
    await p.button('Link up')
    assert.equal(await p.js('navigator.onLine'), true)
  }
  await a.snap('fall-over-1-start')
  for (const p of [a, b]) await p.has('There’s no connection right now', 'dialog .meetingStatus')
  await a.snap('fall-over-2-no-service')
  const [mine, theirs] = [await a.code(), await b.code()]
  await a.useCode(theirs)
  await b.useCode(mine)
  await a.snap('fall-over-3-scanned')
  for (const p of [a, b]) {
    await p.button('They’ve scanned it')
    await p.words()
  }
  await a.snap('fall-over-4-words')
  await a.match()
  await b.match()
  await a.snap('fall-over-5-take-turns')
  await finish(a, b)
  await a.snap('fall-over-6-linked')
  await linked(a, b)
})

test('losing the connection while the camera is open carries on with the same code', async (t) => {
  const [a, b] = await people(t)
  await service(a)
  await a.button('Link up')
  const mine = await a.code()
  assert.equal(await a.js('document.querySelector(".meetingStatus").hidden'), true)
  await goOffline(a)
  await a.has('You’re offline', 'dialog .meetingStatus')
  assert.equal(await a.code(), mine)
  await b.button('Link up')
  await b.useCode(mine)
  await a.useCode(await b.code())
  for (const p of [a, b]) await p.button('They’ve scanned it')
  await a.match()
  await b.match()
  await finish(a, b)
  await linked(a, b)
})

test('a friend’s later code, read while still on the first screen, goes straight to the words', async (t) => {
  const [a, b] = await people(t)
  await introduce(a, b)
  await a.match()
  // Blair starts over with a connection. Ari is already sharing history.
  await b.closeModal()
  await service(b)
  await scanFrom(b)
  await b.button('Link up')
  await b.code()
  await seesCamera(b)
  await point(a, b, '.packetCode canvas')
  await heading(b, 'Compare with Ari')
  assert.equal(await b.js('!!document.querySelector("dialog [name=mine]")'), false)
  await b.match()
  await finish(b, a)
  await linked(a, b)
})

test('a first code read while taking turns, or while exchanging updates, moves the right screen on', async (t) => {
  const [a, b] = await people(t)
  await introduce(a, b)
  await a.match()
  await b.closeModal()
  await b.button('Link up')
  await a.accept(await b.code())
  await a.has('Let Blair scan this screen first', '.toast')
  assert.equal(await a.js('!!document.querySelector(".toast.problem")'), false)
  await b.accept(await a.packet())
  await b.match()
  await finish(b, a)
  for (const p of [a, b]) await p.closeModal()
  await a.button('Account and settings')
  await a.button('Exchange updates')
  await b.button('Link up')
  await a.accept(await b.code())
  await heading(a, 'Meet Blair?')
  await a.button('Connect screens')
  await a.has('Now let Blair scan your code', '.scanWaiting')
  await b.useCode(await a.code())
  for (const p of [a, b]) await p.button('They’ve scanned it')
  await a.has('Your existing link stays active', 'dialog')
  await a.match()
  await b.match()
  await finish(a, b)
  await linked(a, b)
})

test('codes and updates can also travel as files', async (t) => {
  const [a, b] = await people(t)
  const drop = (p, label, name, text) =>
    p.js(
      '(' +
        function (label, name, text) {
          const field = document.querySelector(
            'dialog input[type=file][aria-label="' + label + '"]',
          )
          const files = new DataTransfer()
          files.items.add(new File([text], name))
          field.files = files.files
          field.dispatchEvent(new Event('change', { bubbles: true }))
        }.toString() +
        ')(' +
        [label, name, text].map((x) => JSON.stringify(x)).join() +
        ')',
    )
  const saved = async (p, name) => {
    await p.js(
      'window.kept=null;URL.createObjectURL=(blob)=>{blob.text().then(text=>window.kept=text);return "#"}',
    )
    await p.js('document.querySelectorAll("dialog details").forEach(d=>d.open=true)')
    await p.button(name)
    return p.wait('window.kept')
  }
  for (const p of [a, b]) {
    await p.button('Link up')
    await p.code()
  }
  const [mine, theirs] = [await saved(a, 'Save my code'), await saved(b, 'Save my code')]
  await drop(a, 'Open their file', '302-code.txt', theirs)
  await drop(b, 'Open their file', '302-code.txt', mine)
  for (const p of [a, b]) {
    await p.button('They’ve scanned it')
    await p.match()
  }
  await drop(b, 'Open update', '302-update.llap', await saved(a, 'Save update'))
  await b.has('Finish before', 'dialog')
  await drop(a, 'Open update', '302-update.llap', await saved(b, 'Save update'))
  await heading(a, 'Check both screens')
  await finish(a, b)
  await linked(a, b)
})

test('an approval that is never used stops sharing after ten minutes', async (t) => {
  const [a, b] = await people(t)
  await introduce(a, b)
  await a.js(
    'globalThis.schedule=window.setTimeout;window.setTimeout=(callback,ms,...args)=>schedule(callback,ms>590000?300:ms,...args)',
  )
  await a.match()
  await a.packet()
  await a.js('const then=Date.now();Date.now=()=>then+600001')
  await heading(a, 'Start again together')
  assert.equal(await a.js('!!document.querySelector("dialog [name=mine],.packetCode")'), false)
  await a.button('Start again')
  await heading(a, 'Scan each other’s codes')
  await a.clean()
})

test('two people who removed their link compare a second set of words before linking again', async (t) => {
  const [a, b] = await people(t)
  await connect(a, b)
  await a.button('My network')
  await a.click('.person button[title="Blair"]')
  await a.button('Unlink or block')
  await a.button('Remove direct link')
  await a.has('No links yet', 'main')
  await introduce(a, b)
  const first = await a.words()
  await a.match()
  await b.match()
  // Blair only learns about the removal from this code.
  await b.accept(await a.packet())
  await heading(b, 'Compare once more')
  assert.notDeepEqual(await b.words(), first)
  await a.accept(await b.packet())
  await heading(a, 'Compare once more')
  assert.deepEqual(await a.words(), await b.words())
  await a.match()
  await b.match()
  await finish(a, b)
  await linked(a, b)
})

test('every step fits a 320 pixel screen with long names', async (t) => {
  const [a, b] = await people(t, {
    width: 320,
    height: 640,
    names: ['Alexandria' + 'W'.repeat(38), 'Blair ' + 'M'.repeat(42)],
  })
  await a.button('Link up')
  await b.button('Link up')
  for (const p of [a, b]) {
    await status(p)
    await p.code()
    await fits(p, 'The first scan')
  }
  const [mine, theirs] = [await a.code(), await b.code()]
  await a.useCode(theirs)
  await b.useCode(mine)
  for (const p of [a, b]) {
    await p.has('Now let', '.scanWaiting')
    await fits(p, 'Waiting for a return scan')
    await p.button('They’ve scanned it')
    await p.words()
    await fits(p, 'The words')
    await p.match()
    await p.packet()
    await fits(p, 'Taking turns')
  }
  await b.accept(await a.packet())
  await b.has('Finish before', 'dialog')
  await b.packet()
  await fits(b, 'The second scan')
  await a.accept(await b.packet())
  await heading(a, 'Check both screens')
  await a.packet()
  await fits(a, 'The last scan')
  await finish(a, b)
  for (const p of [a, b]) await fits(p, 'The finished link')
  await linked(a, b)
})

test('a real room service lets go when only one phone can reach it', localOnly, async (t) => {
  const site = await localSite(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Ari')
  await b.enroll('Blair')
  await redirectLocal(a)
  await goOffline(b)
  await introduce(a, b)
  await a.has('Compare with Blair', 'dialog h2')
  assert.ok(await a.js('testRooms.every(ws=>ws.readyState>=2)'))
  await a.match()
  await b.match()
  await finish(a, b)
  await linked(a, b)
})

test('nearby screens link without an internet connection or content QR codes', async (t) => {
  const [a, b] = await people(t)
  await a.button('Write a post')
  await a.fill('text', 'Lanterns by the river')
  await a.button('Post publicly')
  await a.has('Lanterns', 'main')
  for (const p of [a, b]) {
    await p.js(
      `Object.defineProperty(navigator,'onLine',{value:false});window.connections=[];window.RTCPeerConnection=class extends RTCPeerConnection{constructor(options){super(options);connections.push(this)}};true`,
    )
    await scanFrom(p)
    await p.button('Link up')
    await p.has('same Wi-Fi', 'dialog .meetingStatus')
    await seesCamera(p)
  }
  await point(a, b, '.meetingCode canvas')
  await b.has('scan your new code', 'dialog .meetingStatus')
  await point(b, a, '.meetingCode canvas')
  assert.deepEqual(await a.words(), await b.words())
  await a.match()
  assert.equal(await b.js('document.body.innerText.includes("Lanterns")'), false)
  await b.match()
  await linked(a, b)
  await b.button('Home')
  await b.has('Lanterns by the river', 'main')
  for (const p of [a, b])
    assert.ok(
      await p.js(
        'connections.length>0 && connections.every(pc=>!pc.getConfiguration().iceServers.length && pc.signalingState==="closed")',
      ),
    )
})

test('crossed local codes converge on a single meeting and never require a manual role', async (t) => {
  const [a, b] = await people(t)
  const pages = [a, b]
  const frame = (p) => p.js('document.querySelector(".meetingCode canvas").toDataURL()')
  const swap = async () => {
    const [first, second] = await Promise.all(pages.map(frame))
    await Promise.all(
      pages.map((p, i) => p.js('changeFrame(' + JSON.stringify(i ? first : second) + ')')),
    )
  }
  for (const p of pages) {
    await scanFrom(p)
    await p.button('Link up')
    await p.has('same Wi-Fi', 'dialog .meetingStatus')
    await seesCamera(p)
  }
  await swap()
  for (const p of pages) await p.has('scan your new code', 'dialog .meetingStatus')
  await swap()
  assert.deepEqual(await a.words(), await b.words())
  await a.match()
  await b.match()
  await linked(a, b)
})

test('one screen has internet and the other supplies the local offer', async (t) => {
  const [a, b] = await people(t)
  await service(a)
  for (const p of [a, b]) {
    await scanFrom(p)
    await p.button('Link up')
    await p.code()
    await seesCamera(p)
  }
  await point(a, b, '.meetingCode canvas')
  await b.has('You scanned theirs', '.scanProgress')
  await point(b, a, '.meetingCode canvas')
  await a.has('scan your new code', '.meetingStatus')
  await point(a, b, '.meetingCode canvas')
  assert.deepEqual(await a.words(), await b.words())
  await a.match()
  await b.match()
  await linked(a, b)
})

test('large meeting updates offer a system file only after consent', async (t) => {
  const [a, b] = await people(t)
  await a.js(
    'window.sharedFiles=[];navigator.canShare=data=>data.files?.length===1;navigator.share=async data=>sharedFiles.push(await data.files[0].text())',
  )
  await a.button('Write a post')
  await a.fill(
    'text',
    Buffer.from(crypto.getRandomValues(new Uint8Array(1450))).toString('base64url'),
  )
  await a.button('Post publicly')
  await a.wait('!document.querySelector("dialog[open]")')
  await introduce(a, b)
  assert.equal(await a.js('!!document.querySelector("dialog .transferActions")'), false)
  await a.match()
  await a.has('Exchange updates', 'dialog h2')
  assert.equal(await a.js('sharedFiles.length'), 0)
  assert.equal(await a.js('document.querySelector(".packetCode details").open'), false)
  await a.button('Share file')
  await a.wait('sharedFiles.length===1')
  const data = await a.js('sharedFiles[0]')
  const { unpack } = await import('../docs/protocol/transfer.js')
  assert.equal((await unpack(data)).net.people.size, 1)
  await a.closeModal()
  await b.closeModal()
  await a.clean()
})
