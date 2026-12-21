// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { tab } from './flows.mjs'
import { localOnly, localSite, redirectLocal } from './rendezvous.mjs'

async function setup(t) {
  const site = await localSite(t)
  const a = await tab(site),
    b = await tab(site)
  for (const [p, name] of [
    [a, 'Ari'],
    [b, 'Blair'],
  ]) {
    await p.enroll(name)
    await redirectLocal(p)
    await p.js(
      '(' +
        function () {
          const RTC = window.RTCPeerConnection
          window.connections = []
          window.packets = []
          window.RTCPeerConnection = class extends RTC {
            constructor(...args) {
              super(...args)
              connections.push(this)
            }
            createDataChannel(...args) {
              const channel = super.createDataChannel(...args)
              const original = channel.send.bind(channel)
              channel.send = (value) => {
                if (typeof value === 'string' && value.startsWith('{')) {
                  const header = JSON.parse(value)
                  packets.push(header.type)
                }
                original(value)
              }
              return channel
            }
          }
        }.toString() +
        ')()',
    )
  }
  return { site, a, b }
}
async function start(p) {
  await p.button('Link up')
  await p.wait('!!document.querySelector("[name=stun]")')
  assert.ok(!(await p.js('document.querySelector("dialog canvas,dialog video")!==null')))
  await p.button('Start one-scan meeting')
  await p.wait('document.querySelector("[name=invitation]")?.value', 12000)
  return p.js('document.querySelector("[name=invitation]").value')
}
async function paste(p, code) {
  await p.js('document.querySelector("dialog details").open=true')
  await p.fill('invite', code)
  await p.button('Connect screens')
}
async function words(p) {
  await p.wait('document.querySelectorAll("dialog .wordList b").length===8', 15000)
  return p.js('[...document.querySelectorAll("dialog .wordList b")].map(b=>b.textContent)')
}
const confirm = (p) => p.button('Words match · Link and share')
const linked = (p) =>
  p.wait('document.querySelector("dialog")?.innerText.includes("Both screens confirmed")', 14000)
async function released(p) {
  await p.wait('connections.every(c=>c.signalingState==="closed")')
  assert.ok(await p.js('connections.every(c=>c.getTransceivers().length===0)'))
  await p.clean()
}

test(
  'one camera scans the real invitation and both people approve before exchanging history',
  localOnly,
  async (t) => {
    const { a, b } = await setup(t)
    await a.button('New post')
    // The original history cannot fit in a single offline QR.
    const detail = await a.js(
      'Array.from(crypto.getRandomValues(new Uint8Array(3600)),n=>String.fromCharCode(65+n%26)).join("")',
    )
    await a.fill('text', 'Pine trees beside the old depot. ' + detail)
    await a.button('Post')
    await a.has('Pine trees', 'main')
    await a.size(375, 820)
    await start(a)
    await a.snap('one-scan')
    const code = await a.js('document.querySelector(".meetingCodes canvas").toDataURL()')
    await b.js('window.inviteImage=' + JSON.stringify(code))
    await b.js(
      '(' +
        function () {
          navigator.mediaDevices.getUserMedia = async () => {
            const image = new Image()
            image.src = inviteImage
            await image.decode()
            const canvas = document.createElement('canvas')
            canvas.width = canvas.height = 810
            const ctx = canvas.getContext('2d')
            ctx.imageSmoothingEnabled = false
            const stream = canvas.captureStream(10)
            window.tracks = stream.getTracks()
            function draw() {
              ctx.drawImage(image, 0, 0, 810, 810)
              if (stream.active) requestAnimationFrame(draw)
            }
            draw()
            return stream
          }
        }.toString() +
        ')()',
    )
    await start(b)
    assert.deepEqual(await words(a), await words(b))
    await b.wait('tracks.every(t=>t.readyState==="ended")')
    assert.deepEqual(await a.js('packets'), [])
    await b.snap('one-scan-compare')
    await confirm(b)
    await a.has('Blair confirmed', 'dialog')
    await a.snap('one-scan-half')
    assert.deepEqual(await b.js('packets'), ['accept'])
    assert.deepEqual(await a.js('packets'), [])
    assert.ok(!(await b.js('document.body.innerText.includes("Pine trees")')))
    await confirm(a)
    await linked(a)
    await linked(b)
    await a.snap('one-scan-complete')
    for (const p of [a, b]) {
      assert.deepEqual(await p.js('packets'), ['accept', 'history', 'meet', 'saved'])
      assert.ok(await p.js('Math.max(...window.frameSizes)<4096'))
      await p.button('Done')
      await released(p)
    }
    await b.has('Pine trees', 'main')
    assert.ok(
      await b.js(
        'document.querySelector("main").innerText.includes(' + JSON.stringify(detail) + ')',
      ),
    )
    await b.button('Messages')
    await b.button('Message')
    await b.has('Ari', 'dialog')
  },
)

test(
  'simultaneous invitation scans converge on a single data channel and one set of releases',
  localOnly,
  async (t) => {
    const { a, b } = await setup(t)
    const one = await start(a),
      two = await start(b)
    await Promise.all([paste(a, two), paste(b, one)])
    assert.deepEqual(await words(a), await words(b))
    await Promise.all([confirm(a), confirm(b)])
    await linked(a)
    await linked(b)
    for (const p of [a, b]) {
      assert.deepEqual(await p.js('packets'), ['accept', 'history', 'meet', 'saved'])
      await p.closeModal()
      await released(p)
    }
  },
)

test(
  'leaving after one confirmation releases the temporary connection and gives no path',
  localOnly,
  async (t) => {
    const { a, b } = await setup(t)
    const one = await start(a)
    await start(b)
    await paste(b, one)
    await words(a)
    await confirm(a)
    await b.has('Ari confirmed', 'dialog')
    await b.button('Something doesn’t match')
    await a.has('Meeting stopped', 'dialog')
    await a.closeModal()
    for (const p of [a, b]) {
      await released(p)
      assert.ok(!(await p.js('packets.includes("history")')))
      await p.button('Messages')
      await p.has('No conversations yet', 'main')
    }
  },
)
