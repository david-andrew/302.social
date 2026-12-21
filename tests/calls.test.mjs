// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { localOnly, localSite, redirectLocal, turnOn, connected } from './rendezvous.mjs'
import { tab, connect } from './flows.mjs'

function media() {
  globalThis.captures = []
  globalThis.contexts = []
  navigator.mediaDevices.getUserMedia = async ({ audio, video }) => {
    const stream = new MediaStream()
    if (audio) {
      const ctx = new AudioContext()
      contexts.push(ctx)
      const dest = ctx.createMediaStreamDestination()
      const oscillator = ctx.createOscillator()
      const gain = ctx.createGain()
      gain.gain.value = 0.01
      oscillator.connect(gain).connect(dest)
      oscillator.start()
      stream.addTrack(dest.stream.getAudioTracks()[0])
    }
    if (video) {
      const canvas = document.createElement('canvas')
      canvas.width = 320
      canvas.height = 180
      const ctx = canvas.getContext('2d')
      const track = canvas.captureStream(10).getVideoTracks()[0]
      const draw = () => {
        ctx.fillStyle = '#102f26'
        ctx.fillRect(0, 0, 320, 180)
        ctx.fillStyle = '#fafafa'
        ctx.font = '18px sans-serif'
        ctx.fillText('Camera test', 108, 96)
        if (track.readyState === 'live') requestAnimationFrame(draw)
      }
      draw()
      stream.addTrack(track)
    }
    captures.push(...stream.getTracks())
    return stream
  }
}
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
  await a.button(video ? 'Start video call' : 'Start voice call')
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
    await a.has('2 devices connected')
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
    await b.button('Live sharing')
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
