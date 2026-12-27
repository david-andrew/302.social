// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, connect, transfer, phrase } from './flows.mjs'

async function receive(a, text) {
  await a.button('Messages')
  await a.button('Open a message file or code')
  await a.fill('incoming', text)
  await a.button('Open conversation')
}
async function prepare(a) {
  await a.button('Send via another app')
  await a.has('full public network history', 'dialog')
  await a.button('Prepare encrypted update')
  await a.has('Encrypted update ready', 'dialog')
  return a.js('document.querySelector("[name=encrypted]").value')
}
test('an encrypted file works by copy, download and native handoff, with no unsent draft, double delivery or automatic send', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site),
    c = await tab(site)
  await a.enroll('Quinn')
  await b.enroll('Avery')
  await c.enroll('Kai')
  await connect(a, b)
  await a.js(
    'globalThis.sent=[];navigator.canShare=data=>data.files?.length===1;navigator.share=async data=>{const [file]=data.files;globalThis.sent.push({type:file.type,name:file.name,contents:await file.text()})}',
  )
  await a.button('Messages')
  await a.has('at least two other people', 'main')
  await a.button('Message')
  await a.has('save a message here and send it via another app', '.chatStart')
  assert.doesNotMatch(await a.js('document.querySelector("dialog").innerText'), /Send message/)
  await a.fill('text', 'I found my keys.')
  await a.button('Save to chat')
  await a.has('I found my keys.', 'dialog')
  await a.has('Saved here. Not sent automatically.', '.bubbles')
  await a.size(320, 465)
  await a.wait('!!document.querySelector("dialog[data-compact] .chatSettings[hidden]")')
  await a.has('Save here, then share', 'dialog')
  await a.has('Send via another app', '.bubbles')
  await a.has('Direct connections', '.bubbles')
  assert.equal(await a.js('document.querySelectorAll(".chatDelivery").length'), 1)
  assert.ok(
    await a.js(`[...document.querySelectorAll('.bubbles .chatDelivery button')].every(el=>{
    const r=el.getBoundingClientRect(),box=el.closest(".bubbles").getBoundingClientRect()
    return r.height && r.top>=box.top-1 && r.bottom<=box.bottom+1
  })`),
  )
  await a.snap('deliveryCompact')
  assert.ok(
    await a.js(
      'document.querySelector(".sendLine button[type=submit]").getBoundingClientRect().bottom<=innerHeight && document.querySelector("dialog").scrollWidth<=innerWidth',
    ),
  )
  await a.button('Chat controls')
  await a.has('Send via another app', '.chatDelivery')
  await a.size(375, 812)
  await a.fill('text', 'This is only a draft.')
  await a.has('Draft saved', 'dialog')
  await a.size(375, 812)
  await a.snap('deliveryChat')
  const code = await prepare(a)
  assert.ok(code.startsWith('llap:delivery:1:'))
  for (const text of ['Quinn', 'Avery', 'my keys', 'only a draft']) assert.ok(!code.includes(text))
  assert.equal(await a.js('globalThis.sent.length'), 0)
  await a.snap('deliveryReady')
  await a.button('Share file')
  await a.wait('globalThis.sent.length===1')
  assert.deepEqual(await a.js('globalThis.sent[0]'), {
    type: 'text/plain',
    name: '302-update.llap.txt',
    contents: code,
  })
  await a.js('navigator.share=async()=>{throw new DOMException("cancelled","AbortError")}')
  await a.button('Share file')
  await a.clean()
  await site.call('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: site.profile,
    eventsEnabled: true,
    browserContextId: a.context,
  })
  const saving = site.events.length
  await a.button('Save encrypted file')
  const download = await site.download(saving)
  assert.equal(download.suggestedFilename, '302-update.llap.txt')
  const file = download.filePath ?? join(site.profile, download.suggestedFilename)
  assert.equal(await readFile(file, 'utf8'), code)
  await a.closeModal()
  await receive(c, code)
  await c.has('isn’t addressed to this device', 'dialog')
  await c.closeModal()
  await c.has('No conversations yet', 'main')
  await receive(b, code)
  await b.has('I found my keys.', 'dialog .bubbles')
  assert.equal(await b.js('document.querySelector("dialog [name=text]").value'), '')
  await b.closeModal()
  await b.button('Messages')
  await b.button('Open a message file or code')
  const { root } = await b.send('DOM.getDocument')
  const { nodeId } = await b.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: 'dialog input[type=file]',
  })
  await b.send('DOM.setFileInputFiles', { nodeId, files: [file] })
  await b.has('already here', 'dialog')
  await b.has('I found my keys.', 'dialog .bubbles')
  assert.equal(await b.js('document.querySelectorAll(".messageLine").length'), 1)
  await b.clean()
  await c.clean()
})

test('one encrypted update reaches every other group member without native sharing', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site),
    c = await tab(site)
  await a.enroll('Quinn')
  await b.enroll('Avery')
  await c.enroll('Kai')
  await connect(a, b)
  await connect(a, c)
  await transfer(a, b)
  await a.button('Messages')
  await a.button('New group')
  await a.fill('group', 'Book circle')
  await a.click('.pickPerson:nth-child(1) input')
  await a.click('.pickPerson:nth-child(2) input')
  await a.button('Start conversation')
  await a.button('Letter')
  await a.fill('subject', 'Pick for May')
  await a.fill('text', 'Try the new mystery novel.')
  await a.button('Save to chat')
  await a.has('Pick for May', 'dialog .privateLetter')
  await a.js(
    'navigator.canShare=()=>false;navigator.share=async()=>{throw Error("unexpected share")}',
  )
  const code = await prepare(a)
  assert.equal(
    await a.js('document.querySelector("dialog").innerText.includes("Share file")'),
    false,
  )
  for (const other of [b, c]) {
    await receive(other, code)
    await other.has('Pick for May', 'dialog .privateLetter')
    await other.click('dialog .privateLetter summary')
    await other.has('Try the new mystery novel.', 'dialog')
    await other.clean()
  }
  await a.clean()
})

test('compact replies survive lock, merge once and can fall back to a full encrypted file', async (t) => {
  const site = await fixture(t),
    a = await tab(site),
    b = await tab(site)
  await a.enroll('Ari')
  await b.enroll('Bo')
  await connect(a, b)
  await a.button('Messages')
  await a.button('Message')
  await a.button('Letter')
  await a.fill('subject', 'Trip notes')
  await a.fill('text', 'Map and meeting details. '.repeat(410))
  await a.button('Save to chat')
  await a.has('Trip notes', 'dialog')
  const first = await prepare(a)
  await a.closeModal()
  await receive(b, first)
  await b.has('Trip notes', 'dialog')
  await b.closeModal()
  await b.button('Account and settings')
  await b.button('Lock 302 now')
  await b.has('Welcome back')
  await b.fill('password', phrase)
  await b.button('Unlock')
  await b.ready()
  await b.button('Messages')
  await b.click('.openChat')
  await b.fill('text', 'See you at the gate.')
  await b.button('Save to chat')
  await b.has('See you at the gate.', 'dialog')
  await b.size(375, 812)
  await b.button('Send via another app')
  await b.has('Include 1 signed record', 'dialog')
  await b.snap('compact')
  await b.button('Prepare just the changes')
  await b.has('Changes only.', 'dialog')
  const readCode = () => b.js('document.querySelector("[name=encrypted]").value')
  const tiny = await readCode()
  assert.ok(tiny.startsWith('llap:changes:1:'))
  await b.button('Make a full file instead')
  await b.has('Full file.', 'dialog')
  const full = await readCode()
  assert.ok(full.startsWith('llap:delivery:1:'))
  assert.ok(tiny.length < full.length / 2)
  await b.closeModal()
  await receive(a, tiny)
  await a.has('See you at the gate.', 'dialog .bubbles')
  await a.closeModal()
  await receive(a, tiny)
  await a.has('already here', 'dialog')
  assert.equal(await a.js('document.querySelectorAll(".messageLine").length'), 2)
  await a.closeModal()
  await b.button('Account and settings')
  await b.button('Storage space')
  await b.click('dialog details summary')
  await b.button('Clear exchange hints')
  await b.wait('!document.querySelector("dialog").textContent.includes("Clear exchange hints")')
  await b.closeModal()
  await b.button('Messages')
  await b.click('.openChat')
  await b.has('Trip notes', 'dialog')
  await b.button('Send via another app')
  assert.equal(
    await b.js('document.querySelector("dialog").innerText.includes("Prepare just the changes")'),
    false,
  )
  await a.clean()
  await b.clean()
})
