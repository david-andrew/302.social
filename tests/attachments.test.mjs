// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { fixture } from './browser.mjs'
import { tab, connect, transfer, connectRelay } from './flows.mjs'
import { pair } from './pair.mjs'
import { media } from './media.mjs'
import { serve } from '../server.mjs'

const audio = async (p) => {
  await p.send('Page.bringToFront')
  await p.js('(' + media.toString() + ')()')
}
const silent = (p) => p.wait('captures.length > 0 && captures.every(t=>t.readyState==="ended")')
const ready = (p) => p.wait('document.querySelector("dialog audio")?.readyState >= 1')
async function record(p) {
  await p.button('Voice note')
  await p.button('Start recording')
  await p.has('Stop recording', 'dialog')
  await p.wait('document.querySelector("[role=timer]")?.textContent.startsWith("1s")')
  await p.button('Stop recording')
  await silent(p)
  await ready(p)
}
async function photo(p) {
  await p.button('Photo')
  await p.has('Choose a photo', 'dialog')
  const { root } = await p.send('DOM.getDocument')
  const { nodeId } = await p.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: 'dialog[open] input[type=file]',
  })
  await p.send('DOM.setFileInputFiles', {
    nodeId,
    files: [fileURLToPath(new URL('../docs/art/scene6.jpg', import.meta.url))],
  })
  await p.wait('document.querySelector(".messageMedia img")?.naturalWidth > 0')
  await p.fill('alt', 'A quiet place to meet')
  await p.fill('caption', 'Near the old station')
}
async function thread(p) {
  await p.button('Messages')
  await p.wait('!!document.querySelector(".openChat")')
  await p.click('.openChat')
}
test('a group moves between writing, voice and a described photo without sending its draft', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site),
    c = await tab(site)
  await a.enroll('Sky')
  await b.enroll('Jay')
  await c.enroll('Robin')
  await connect(a, b)
  await connect(a, c)
  await audio(a)
  await a.button('Messages')
  await a.button('New group')
  await a.fill('group', 'Spring walk')
  await a.click('.pickPerson:nth-child(1) input')
  await a.click('.pickPerson:nth-child(2) input')
  await a.button('Start conversation')
  await a.size(375, 812)
  await a.button('Letter')
  await a.fill('subject', 'Unfinished')
  await a.fill('text', 'This letter stays on my device')
  await a.has('Draft saved', 'dialog')
  await record(a)
  await a.fill('caption', 'Take the train to the lake.')
  await a.snap('voice-preview')
  await a.button('Send voice note')
  await a.has('Take the train to the lake.', '.bubbles')
  assert.equal(
    await a.js('document.querySelector("[name=text]").value'),
    'This letter stays on my device',
  )
  assert.equal(await a.js('document.querySelector("[name=subject]").value'), 'Unfinished')
  await a.closeModal()
  await transfer(a, b)
  await thread(b)
  await b.has('Take the train to the lake.', '.bubbles')
  assert.ok(
    await b.js(
      '!document.querySelector("dialog audio") && !document.body.innerText.includes("Unfinished")',
    ),
  )
  await b.button('Open voice note')
  await ready(b)
  assert.ok(await b.js('document.querySelector("dialog audio").paused'))
  await b.button('Reply')
  await b.has('Replying to Voice note', 'dialog')
  await b.size(360, 800)
  await photo(b)
  await b.snap('photo-preview')
  await b.button('Send photo')
  await b.has('Near the old station', '.bubbles')
  await b.has('In reply to Sky', '.bubbles')
  await b.wait('!document.querySelector(".replyContext")')
  await b.closeModal()
  await transfer(b, c)
  await c.size(375, 812)
  await thread(c)
  await c.has('Near the old station', '.bubbles')
  await c.has('A quiet place to meet', '.bubbles')
  assert.ok(await c.js('!document.querySelector(".messageMedia")'))
  await c.snap('received-media')
  assert.ok(
    await c.js(
      'document.querySelector(".sendLine button[type=submit]").getBoundingClientRect().bottom<=document.querySelector("dialog").getBoundingClientRect().bottom',
    ),
  )
  await c.button('Open voice note')
  await ready(c)
  await c.button('Show photo')
  await c.wait('document.querySelector(".messageMedia img")?.naturalWidth > 0')
  assert.equal(
    await c.js('document.querySelector(".messageMedia img").alt'),
    'A quiet place to meet',
  )
  await c.snap('opened-media')
  await c.js(
    'globalThis.savedAudio=document.querySelector("dialog audio");savedAudio.muted=true;savedAudio.play()',
  )
  await c.closeModal()
  await c.wait('savedAudio.paused && !savedAudio.hasAttribute("src")')
  for (const page of [a, b, c]) await page.clean()
})

test('a microphone is released on cancel, leaving the recorder and late permission', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Pia')
  await b.enroll('Rob')
  await connect(a, b)
  await a.send('Page.bringToFront')
  await a.button('Messages')
  await a.button('Message')
  await a.button('Voice note')
  await a.button('Start recording')
  await a.has('Microphone unavailable', 'dialog')
  await audio(a)
  assert.equal(await a.js('captures.length'), 0)
  await a.button('Start recording')
  await a.has('Stop recording', 'dialog')
  await a.button('Cancel recording')
  await silent(a)
  await a.button('Start recording')
  await a.has('Stop recording', 'dialog')
  await a.button('Back')
  await silent(a)
  await a.button('Voice note')
  await a.button('Start recording')
  await a.has('Stop recording', 'dialog')
  await a.js('window.dispatchEvent(new Event("pagehide"))')
  await silent(a)
  await a.has('Recording cancelled', 'dialog')
  await a.js(
    '(()=>{const get=navigator.mediaDevices.getUserMedia;navigator.mediaDevices.getUserMedia=async opts=>{await new Promise(r=>globalThis.finishPermission=r);return get(opts)}})()',
  )
  await a.button('Start recording')
  await a.wait('!!globalThis.finishPermission')
  await a.closeModal()
  await a.js('finishPermission()')
  await a.wait('captures.length===4')
  await silent(a)
  assert.ok(await a.js('!document.querySelector(".openChat")'))
  await a.clean()
})

const relaySource = new URL('../../llap/protocol/relay.js', import.meta.url)
test(
  'a new receiving device stops a photo for review, and losing a link stops an open recorder',
  { skip: !existsSync(relaySource) },
  async (t) => {
    const { relay } = await import(relaySource)
    const r = await relay(':memory:')
    t.after(() => r.close())
    const site = await fixture(t, (req, res) =>
      req.url.startsWith('/v1/') ? r.handle(req, res) : serve(req, res),
    )
    const a = await tab(site),
      b = await tab(site),
      other = await tab(site)
    await a.enroll('Sky', site.url)
    await b.enroll('Robin', site.url)
    await connectRelay(a, b, r)
    await a.button('Messages')
    await a.button('Message')
    await photo(a)
    await pair(b, other, site.url)
    await a.has('The receiving devices changed', 'dialog')
    assert.ok(!(await a.js('document.querySelector("dialog").innerText.includes("Send photo")')))
    const mails = () => [...r.net.events.values()].filter((e) => e.body.type === 'mail')
    assert.equal(mails().length, 0)
    await a.button('Review devices')
    await a.has('1 device added.', 'dialog')
    await a.button('Use these devices')
    await a.has('Send photo', 'dialog')
    assert.equal(await a.js('document.querySelector("[name=alt]").value'), 'A quiet place to meet')
    await a.button('Send photo')
    await a.has('Near the old station', '.bubbles')
    assert.equal(mails().length, 1)
    assert.equal(mails()[0].body.box.keys.length, 3)
    assert.ok(!JSON.stringify(mails()).includes('old station'))
    await thread(other)
    await other.has('Near the old station', '.bubbles')
    await other.button('Show photo')
    await other.wait('document.querySelector(".messageMedia img")?.naturalWidth>0')
    await other.button('Enlarge photo')
    await other.wait('document.querySelector(".photoViewer img")?.naturalWidth>0')
    await other.js('window.oldPhoto=document.querySelector(".photoViewer img"); true')
    await audio(a)
    await a.button('Voice note')
    await a.button('Start recording')
    await a.has('Stop recording', 'dialog')
    await b.button('My network')
    await b.button('Open profile')
    await b.button('Unlink or block')
    await b.button('Remove direct link')
    await a.has('This conversation is unavailable', 'dialog')
    await silent(a)
    await other.has('Messages are unavailable', 'dialog')
    assert.ok(await other.js('!oldPhoto.hasAttribute("src")'))
    assert.equal(mails().length, 1)
    assert.ok(await other.js('!document.querySelector(".messageMedia")'))
    for (const p of [a, b, other]) await p.clean()
  },
)

async function clipboard(p, action) {
  const transfer = async (action) => {
    const source = new DataTransfer()
    if (action === 'text') source.setData('text/plain', 'https://example.org/keyboard')
    else {
      const canvas = document.createElement('canvas')
      canvas.width = 1100
      canvas.height = 680
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#f7f7f5'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = '#244837'
      ctx.font = 'bold 55px sans-serif'
      ctx.fillText('It works on my machine.', 55, 120)
      ctx.font = '32px monospace'
      ctx.fillText('Now testing the next machine…', 55, 220)
      const image = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
      source.items.add(new File([image], 'private-name.png', { type: 'image/png' }))
    }
    const e =
      action === 'drop'
        ? new DragEvent('drop', { dataTransfer: source, bubbles: true, cancelable: true })
        : new ClipboardEvent('paste', { clipboardData: source, bubbles: true, cancelable: true })
    document.querySelector('dialog textarea[name=text]').dispatchEvent(e)
    return e.defaultPrevented
  }
  return p.js('(' + transfer.toString() + ')(' + JSON.stringify(action) + ')')
}
test('a pasted or dropped screenshot gets a private preview and can be enlarged without a download', async (t) => {
  const site = await fixture(t)
  const a = await tab(site, { width: 375, height: 812 }),
    b = await tab(site, { width: 360, height: 800 })
  await a.enroll('Rae')
  await b.enroll('Dev')
  await connect(a, b)
  await a.button('Messages')
  await a.button('Message')
  await a.fill('text', 'Still a private draft')
  assert.equal(await clipboard(a, 'text'), false)
  assert.equal(await clipboard(a, 'drop'), true)
  await a.wait('document.querySelector(".messageMedia img")?.naturalWidth>0')
  await a.button('Back')
  assert.equal(await a.js('document.querySelector("[name=text]").value'), 'Still a private draft')
  assert.equal(await a.js('document.querySelectorAll(".messageLine").length'), 0)
  assert.equal(await clipboard(a, 'paste'), true)
  await a.wait('document.querySelector(".messageMedia img")?.naturalWidth>0')
  await a.button('Send photo')
  await a.has('Image description', 'dialog')
  await a.fill('alt', 'A bug report about the second machine')
  await a.fill('caption', 'Testing is going well.')
  await a.snap('screenshot-preview')
  await a.button('Send photo')
  await a.has('Testing is going well.', '.bubbles')
  assert.equal(await a.js('document.querySelector("[name=text]").value'), 'Still a private draft')
  await a.closeModal()
  await transfer(a, b)
  await thread(b)
  await b.has('Testing is going well.', '.bubbles')
  assert.ok(
    await b.js(
      '!document.querySelector(".messageMedia")&&!document.body.innerText.includes("Still a private draft")',
    ),
  )
  await b.button('Show photo')
  await b.wait('document.querySelector(".messageMedia img")?.naturalWidth>0')
  await b.js('window.earlierPhoto=document.querySelector(".messageMedia img");true')
  await b.button('Enlarge photo')
  await b.wait('document.querySelector(".photoViewer img")?.naturalWidth===1100')
  assert.ok(await b.js('!earlierPhoto.hasAttribute("src")'))
  await b.snap('screenshot-view')
  await b.button('Zoom in')
  assert.ok(
    await b.js(
      '(()=>{const p=document.querySelector(".photoViewer .messageMedia");const d=document.querySelector("dialog");return p.scrollWidth>p.clientWidth && d.scrollWidth<=d.clientWidth})()',
    ),
  )
  await b.snap('screenshot-zoom')
  await b.button('Fit to screen')
  await b.button('Back to conversation')
  await b.wait('document.querySelector(".bubbles .enlargePhoto img")?.naturalWidth===1100')
  await b.closeModal()
  await b.click('.openChat')
  await b.has('Show photo', 'dialog')
  assert.equal(await b.js('document.querySelectorAll(".messageMedia").length'), 0)
  for (const p of [a, b]) await p.clean()
})
