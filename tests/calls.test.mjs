// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { localOnly, localSite, redirectLocal, turnOn, connected } from './rendezvous.mjs'
import { tab, connect } from './flows.mjs'

import { media } from './media.mjs'
async function profile(site, name) {
  const p = await tab(site)
  await redirectLocal(p)
  await p.enroll(name)
  return p
}
async function ready(...list) {
  for (const p of list) {
    await p.js('(' + media.toString() + ')()')
    await turnOn(p)
  }
  for (const p of list) await connected(p)
}
const stopped = (p) =>
  p.wait(
    'captures.length>0 && captures.every(t=>t.readyState==="ended") && !document.querySelector(".audioRack audio")',
  )
const joined = (p) => p.has('In a call', 'dialog')
async function start(a, video) {
  await a.button(video ? 'Video call' : 'Voice call')
}
async function answer(b, video) {
  await b.button('View call')
  await b.button(video ? 'Answer with video' : 'Answer with voice')
}
test(
  'a video invitation captures nothing on the recipient before consent, and voice can switch to video and text',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await profile(site, 'Ravi'),
      b = await profile(site, 'Tina')
    await connect(a, b)
    await ready(a, b)
    await a.button('Messages')
    await a.button('Message')
    await start(a, true)
    await b.has('is calling')
    assert.equal(await b.js('captures.length'), 0)
    await answer(b, false)
    await joined(a)
    await joined(b)
    assert.deepEqual(await b.js('captures.map(t=>t.kind)'), ['audio'])
    await b.wait('document.querySelector(".callTile:not(.self) video")?.videoWidth>0')
    await b.snap('voice-answer')
    await b.button('Mute')
    await a.has('Muted', 'dialog')
    assert.ok(await b.js('!captures[0].enabled'))
    await b.button('Camera on')
    await a.wait('document.querySelector(".callTile:not(.self) video")?.videoWidth>0')
    await a.snap('both-cameras')
    await b.button('Camera off')
    await b.wait('captures[1].readyState==="ended"')
    await a.wait('!document.querySelector(".callTile:not(.self) video")')
    await b.button('Unmute')
    await b.button('Message during call')
    await b.fill('text', 'Notes during the call')
    await b.button('Send message')
    await b.has('Notes during the call', 'dialog')
    await b.button('Return to call')
    await b.button('End call')
    await a.has('Call finished', 'dialog')
    await stopped(a)
    await stopped(b)
    await a.clean()
    await b.clean()
  },
)
test(
  'three people join a voice mesh, a participant leaves, and the host ends the remaining call',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await profile(site, 'Sandy'),
      b = await profile(site, 'River'),
      c = await profile(site, 'Oak')
    await connect(a, b)
    await connect(a, c)
    for (const p of [a, b]) {
      await p.button('Account and settings')
      await p.button('Exchange updates')
    }
    await b.accept(await a.packet())
    await b.has('Added', 'dialog')
    await a.closeModal()
    await b.closeModal()
    await ready(a, b, c)
    await connected(a, '2 devices connected')
    await a.button('Messages')
    await a.button('New group')
    await a.click('.pickPerson:nth-child(1) input')
    await a.click('.pickPerson:nth-child(2) input')
    await a.button('Start conversation')
    await start(a, false)
    await answer(b, false)
    await answer(c, false)
    for (const p of [a, b, c]) {
      await p.wait('document.querySelectorAll(".audioRack audio").length===2', 15000)
      assert.ok(await p.js('captures.length===1&&captures[0].kind==="audio"'))
    }
    await a.size(390, 850)
    await a.snap('group-voice')
    await b.button('Camera on')
    for (const p of [a, c])
      await p.wait('document.querySelector(".callTile:not(.self) video")?.videoWidth>0')
    await c.button('Camera on')
    await a.wait(
      '[...document.querySelectorAll(".callTile:not(.self) video")].filter(video=>video.videoWidth>0).length===2',
    )
    await a.snap('group-video')
    await c.button('End call')
    await stopped(c)
    for (const p of [a, b]) await p.wait('document.querySelectorAll(".audioRack audio").length===1')
    await a.button('End call')
    await stopped(a)
    await stopped(b)
    await a.clean()
    await b.clean()
    await c.clean()
  },
)

test(
  'declining leaves the microphone off and releases the caller’s tracks',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await profile(site, 'A'),
      b = await profile(site, 'B')
    await connect(a, b)
    await ready(a, b)
    await a.button('Messages')
    await a.button('Message')
    await start(a, false)
    await b.button('Decline')
    await a.has('Call declined.')
    await stopped(a)
    assert.equal(await b.js('captures.length'), 0)
    await a.clean()
    await b.clean()
  },
)
test(
  'removing a link ends an active conversation and releases all capture tracks',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await profile(site, 'A'),
      b = await profile(site, 'B')
    await connect(a, b)
    await ready(a, b)
    await a.button('Messages')
    await a.button('Message')
    await start(a, true)
    await answer(b, true)
    await joined(a)
    await joined(b)
    await a.closeModal()
    await a.button('My network')
    await a.button('Open profile')
    await a.button('Unlink or block')
    await a.button('Remove direct link')
    await stopped(a)
    await stopped(b)
    await a.clean()
    await b.clean()
  },
)
test(
  'a late camera result after the other participant hangs up releases immediately',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await profile(site, 'A'),
      b = await profile(site, 'B')
    await connect(a, b)
    await ready(a, b)
    await a.button('Messages')
    await a.button('Message')
    await start(a, true)
    await b.button('View call')
    await b.js(
      '(()=>{const get=navigator.mediaDevices.getUserMedia;navigator.mediaDevices.getUserMedia=async opts=>{await new Promise(r=>globalThis.finishPermission=r);return get(opts)}})()',
    )
    await b.button('Answer with video')
    await b.wait('!!globalThis.finishPermission')
    await a.button('End call')
    await b.has('Call finished', 'dialog')
    await b.js('finishPermission()')
    await stopped(a)
    await stopped(b)
    await a.clean()
    await b.clean()
  },
)

test(
  'allowing updates with incoming calls off never activates recipients’ media',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await profile(site, 'Mario'),
      b = await profile(site, 'Luisa')
    await connect(a, b)
    await ready(a, b)
    await b.button('Account and settings')
    await b.button('Calls and direct connections')
    await b.js(
      '(()=>{const e=document.querySelector("select[name=calls]");e.value="off";e.dispatchEvent(new Event("change"))})()',
    )
    await b.has('Incoming calls updated.')
    await b.closeModal()
    await a.button('Messages')
    await a.button('Message')
    await start(a, false)
    await a.has('Call declined.')
    assert.equal(await b.js('captures.length'), 0)
    assert.equal(await b.js('!!document.querySelector(".callBar")'), false)
    await stopped(a)
    await connected(b)
    await a.clean()
    await b.clean()
  },
)

test(
  'one tap on Video rings a default profile without enabling history exchange',
  localOnly,
  async (t) => {
    const site = await localSite(t, true)
    const a = await profile(site, 'Ravi'),
      b = await profile(site, 'Tina')
    await connect(a, b)
    for (const p of [a, b]) await p.js('(' + media.toString() + ')()')
    await a.button('Messages')
    await a.button('Message')
    await start(a, true)
    await b.has('is calling')
    assert.equal(await b.js('captures.length'), 0)
    await answer(b, true)
    await joined(a)
    await joined(b)
    for (const p of [a, b])
      await p.wait('document.querySelector(".callTile:not(.self) video")?.videoWidth>0')
    await a.button('End call')
    await stopped(a)
    await stopped(b)
    for (const p of [a, b]) {
      await p.closeModal()
      await p.button('Account and settings')
      await p.button('Calls and direct connections')
      await p.has('Who can call this device?', 'dialog')
      assert.doesNotMatch(
        await p.js('document.querySelector("dialog").innerText'),
        /Turn on direct connections|I understand/,
      )
      await p.click('.sharingSetup > summary')
      await p.has('Turn on direct connections', 'dialog')
      assert.equal(await p.js('document.querySelector("dialog [name=accept]").checked'), false)
      await p.clean()
    }
  },
)

test(
  'an away contact can join while the caller waits, and cancelling releases local capture',
  localOnly,
  async (t) => {
    const site = await localSite(t, true)
    const a = await profile(site, 'Ravi'),
      b = await profile(site, 'Tina')
    await connect(a, b)
    await b.close()
    await a.js('(' + media.toString() + ')()')
    await a.button('Messages')
    await a.button('Message')
    await start(a, true)
    await a.has('Waiting for Tina to open and unlock 302', 'dialog')
    await a.button('Cancel')
    await a.wait('!!document.querySelector(".chatPane")')
    await stopped(a)
    const next = await tab(site, { context: b.context })
    await redirectLocal(next)
    await next.js('(' + media.toString() + ')()')
    const { unlockHere } = await import('./people-site.mjs')
    await start(a, false)
    await unlockHere(next)
    await next.wait('document.body.innerText.includes("is calling")', 13000)
    await answer(next, false)
    await joined(a)
    assert.deepEqual(await a.js('captures.filter(t=>t.readyState==="live").map(t=>t.kind)'), [
      'audio',
    ])
    await next.button('End call')
    await stopped(a)
    await stopped(next)
    await a.clean()
    await next.clean()
  },
)

test(
  'a denied call can ask again from the tap and the recipient can answer by voice after a block',
  localOnly,
  async (t) => {
    const site = await localSite(t, true)
    const a = await profile(site, 'Ravi'),
      b = await profile(site, 'Tina')
    await connect(a, b)
    for (const p of [a, b]) {
      await p.js('(' + media.toString() + ')()')
      await p.js(`(()=>{
      const original = navigator.mediaDevices.getUserMedia
      globalThis.requests=[]
      navigator.mediaDevices.getUserMedia=async constraints=>{
        requests.push([constraints.audio,!!constraints.video])
        if(requests.length===1)throw new DOMException('denied','NotAllowedError')
        return original(constraints)
      }
   })()`)
    }
    await a.button('Messages')
    await a.button('Message')
    assert.equal(
      await a.js(
        `(()=>{document.querySelector('[aria-label="Video call"]').click();return requests.length})()`,
      ),
      1,
    )
    await a.has('Ask again', 'dialog')
    assert.equal(await b.js('requests.length'), 0)
    await a.button('Ask again')
    await answer(b, true)
    await b.has('Ask again', 'dialog')
    assert.equal(await b.js('captures.length'), 0)
    await b.button('Use voice instead')
    await joined(a)
    await joined(b)
    assert.deepEqual(await a.js('requests'), [
      [true, true],
      [true, true],
    ])
    assert.deepEqual(await b.js('requests'), [
      [true, true],
      [true, false],
    ])
    await b.js(
      `(()=>{const get=navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia=async()=>{navigator.mediaDevices.getUserMedia=get;throw new DOMException('blocked','NotAllowedError')}})()`,
    )
    await b.button('Camera on')
    await b.has('Allow access to your camera', 'dialog')
    await a.has('In a call', 'dialog')
    await b.button('Ask again')
    await a.wait('document.querySelector(".callTile:not(.self) video")?.videoWidth>0')
    await a.button('End call')
    await stopped(a)
    await stopped(b)
    await a.clean()
    await b.clean()
  },
)

test(
  'cancelling during a permission prompt releases late tracks without inviting anyone',
  localOnly,
  async (t) => {
    const site = await localSite(t, true)
    const a = await profile(site, 'Ravi'),
      b = await profile(site, 'Tina')
    await connect(a, b)
    await a.js('(' + media.toString() + ')()')
    await a.js(
      `(()=>{const get=navigator.mediaDevices.getUserMedia;navigator.mediaDevices.getUserMedia=async opts=>{await new Promise(r=>globalThis.finishPermission=r);return get(opts)}})()`,
    )
    await a.button('Messages')
    await a.button('Message')
    await start(a, true)
    await a.wait('!!globalThis.finishPermission')
    await a.button('Cancel')
    await a.js('finishPermission()')
    await stopped(a)
    assert.ok(await b.js('!document.querySelector(".callBar")'))
    await a.clean()
    await b.clean()
  },
)
