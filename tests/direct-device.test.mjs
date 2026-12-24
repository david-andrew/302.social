// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { phrase, tab, scanFrom } from './flows.mjs'
import { localOnly, localSite, redirectLocal } from './rendezvous.mjs'
import { deviceMenu, code, secondPhrase, paste } from './pair.mjs'

async function setup(t) {
  const site = await localSite(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('River')
  for (const p of [a, b]) {
    await redirectLocal(p)
    await p.js(
      '(' +
        function () {
          const RTC = window.RTCPeerConnection
          window.connections = []
          window.RTCPeerConnection = class extends RTC {
            constructor(...args) {
              super(...args)
              connections.push(this)
            }
            createDataChannel(label, opts) {
              this.channelName = label
              return super.createDataChannel(label, opts)
            }
          }
        }.toString() +
        ')()',
    )
  }
  await b.button('I have a profile')
  await b.button('Link this device')
  await b.wait('document.querySelectorAll(".wordList b").length===8')
  return { a, b }
}

const words = async (p) => {
  await p.wait('document.querySelectorAll(".wordList b").length===8')
  return p.js('[...document.querySelectorAll(".wordList b")].map(b=>b.textContent)')
}
async function grant(a, b, { automatic = false } = {}) {
  const first = await words(b)
  await scanFrom(a, b, '.exchange canvas')
  await deviceMenu(a)
  await a.button('Add device')
  await a.has('Check both screens', 'dialog')
  assert.deepEqual(await words(a), first)
  await a.wait('videoTracks.every(t=>t.readyState==="ended")')
  await a.fill('label', 'Pocket device')
  if (automatic) {
    assert.equal(await a.js('document.querySelector("[name=sendOnce]").checked'), false)
    await a.click('[name=sendOnce]')
  }
  await a.click('[name=wordsMatch]')
  await a.fill('currentPassword', phrase)
  await a.button('Approve my device')
  await a.has('Open this approval', 'dialog')
  assert.notDeepEqual(await words(a), first)
}

test(
  'one explicit choice sends the approval once and the password manager can reuse the saved passphrase',
  localOnly,
  async (t) => {
    const { a, b } = await setup(t)
    await b.button('Compare words')
    await b.button('Receive directly')
    await b.has('Waiting for your original device', 'dialog')
    await grant(a, b, { automatic: true })
    await a.wait(
      'document.querySelector("dialog")?.innerText.includes("Approval received.")',
      18000,
    )
    await b.has('Is this your profile?', 'dialog')
    assert.deepEqual(await words(a), await words(b))
    for (const p of [a, b]) {
      await p.wait('connections.length===1 && connections[0].signalingState==="closed"')
      assert.deepEqual(await p.js('connections[0].getConfiguration().iceServers'), [])
    }
    const autocomplete = 'document.querySelector("[name=password]").autocomplete'
    assert.equal(await b.js(autocomplete), 'current-password')
    await b.fill('password', phrase)
    await b.button('Choose a different passphrase')
    assert.equal(await b.js(autocomplete), 'new-password')
    assert.equal(await b.js('document.querySelector("[name=password]").value'), '')
    await b.has('Suggest a password for me', 'dialog')
    await b.button('Use my saved 302 passphrase')
    assert.equal(await b.js(autocomplete), 'current-password')
    await b.fill('password', phrase)
    await b.click('[name=wordsMatch]')
    await b.button('Finish linking')
    await b.ready()
    await b.go()
    await b.has('Welcome back')
    await b.fill('password', phrase)
    await b.button('Unlock')
    await b.ready()
    await a.clean()
    await b.clean()
  },
)

test(
  'one scan returns a large device approval on a data-only connection and still requires the second check',
  localOnly,
  async (t) => {
    const { a, b } = await setup(t)
    for (let i = 0; i < 4; i++) {
      await a.button('New post')
      const body = await a.js(
        'Array.from(crypto.getRandomValues(new Uint8Array(3800)),n=>String.fromCharCode(65+n%26)).join("")',
      )
      await a.fill('text', 'Map ' + i + ' ' + body)
      await a.button('Post publicly')
      await a.has('Map ' + i, 'main')
    }
    await b.size(375, 812)
    await b.button('Receive directly')
    await b.has('Waiting for your original device', 'dialog')
    await b.snap('return-ready')
    await grant(a, b)
    assert.ok((await code(a)).length > 12000)
    await a.button('Send directly')
    await a.wait(
      'document.querySelector("dialog")?.innerText.includes("Approval received.")',
      18000,
    )
    await b.has('Is this your profile?', 'dialog')
    assert.deepEqual(await words(a), await words(b))
    for (const p of [a, b]) {
      await p.wait('connections.length===1&&connections[0].signalingState==="closed"')
      assert.ok(
        await p.js(
          'connections[0].getTransceivers().length===0&&connections[0].channelName==="llap-device/1"',
        ),
      )
      assert.ok(await p.js('frameSizes.every(n=>n<4096)'))
      await p.clean()
    }
    await b.fill('password', secondPhrase)
    await b.button('Finish linking')
    assert.ok(await b.js('!document.querySelector("[name=wordsMatch]").checked'))
    await b.click('[name=wordsMatch]')
    await b.button('Finish linking')
    await b.ready()
    await b.has('Map 0', 'main')
    assert.ok(await b.js('!document.querySelector(".liveSummary")'))
    await a.button('Done')
    await a.has('Pocket device', 'dialog')
    await b.clean()
  },
)

test(
  'a cancelled direct transfer can fall back to the very same approval file',
  localOnly,
  async (t) => {
    const { a, b } = await setup(t)
    await b.button('Receive directly')
    await b.has('Waiting for your original device', 'dialog')
    await b.has('Cancel stops the transfer', 'dialog')
    await b.button('Cancel transfer')
    await b.has('Receive directly', 'dialog')
    await grant(a, b)
    await a.button('Send directly')
    await a.has('Receive directly on the new device first', 'dialog')
    await paste(b, 'approval', await code(a))
    await b.has('Is this your profile?', 'dialog')
    assert.deepEqual(await words(a), await words(b))
    await a.button('Remove unfinished device')
    await a.has('Remove Pocket device?', 'dialog')
    await a.fill('currentPassword', phrase)
    await a.button('Remove device')
    await a.has('Device removed', 'dialog')
    await a.button('Done')
    await a.has('Removed devices', 'dialog')
    assert.equal(
      await a.js('document.querySelectorAll("dialog .deviceList .deviceItem").length'),
      1,
    )
    await a.closeModal()
    await b.closeModal()
    await b.clean()
    await a.clean()
  },
)
