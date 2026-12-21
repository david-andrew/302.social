// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { tab, connectRelay } from './flows.mjs'
import { setup, phone, options, create, confirm, getInvite } from './invited.mjs'
import { photo, audio, ready, silent } from './chat-media.mjs'

async function pair(t) {
  let room = 2048
  const service = await setup(t, {
    maxMediaBytes: 64 * 1024 * 1024,
    sampleResources: () => ({ disk: room * 1024 * 1024 }),
  })
  const { site, url, r } = service
  const a = await tab(site, phone),
    b = await tab(site, phone)
  await create(a, url, 'Robin')
  await confirm(a)
  const join = await getInvite(a)
  await create(b, join, 'Alex')
  await confirm(b)
  const change = (mb, checks = 1) => {
    room = mb
    for (let i = 0; i < checks; i++) r.checkResources()
  }
  return { a, b, ...service, change }
}
async function status(page) {
  await page.button('Account and settings')
  await page.button('Service status')
  await page.has('Service status', 'dialog')
}
const fits = async (p) => {
  assert.equal(
    await p.js(
      'document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll("dialog[open],.statusButton")].every(el=>el.scrollWidth<=el.clientWidth+1)',
    ),
    true,
  )
}
const signal = (p, text) => p.has(text, 'dialog [data-service-notice]')

test(
  'a volunteer can visibly acknowledge an issue without opening a chat to an unlinked person',
  options,
  async (t) => {
    const { a, b, r, change, traffic } = await pair(t)
    await status(a)
    await a.has('Working normally', 'dialog')
    await a.button('Be the service contact')
    await a.has('You’re the service contact', 'dialog')
    await a.snap('service-volunteer')
    await a.closeModal()
    await status(b)
    await b.has('Robin is listed by this service.', 'dialog')
    assert.ok(
      !(await b.js('document.querySelector("dialog").innerText.includes("Open conversation")')),
    )
    await b.closeModal()
    const before = r.net.tip
    const posts = () =>
      traffic.filter((x) => x.method === 'POST' && x.path !== '/v1/contact').length
    const sent = posts()
    change(180)
    await b.has('Let Robin know', 'main')
    await fits(b)
    await b.snap('status-home')
    await b.button('Service status')
    await b.has('You can still send short messages', 'dialog')
    await b.has('Use the way you got your invitation', 'dialog')
    await b.snap('status-person')
    await fits(b)
    await a.button('Service status')
    await a.has('Check free space', 'dialog')
    await a.snap('status-host')
    await a.button('Let people know I’ve seen this')
    await b.has('Robin has seen this.', 'dialog')
    await b.snap('status-seen')
    await a.has('You’ve let everyone know', 'dialog')
    await a.closeModal()
    await a.button('Account and settings')
    await a.button('Invite a friend')
    await a.has('Invitations paused', 'dialog')
    assert.ok(
      !(await a.js('document.querySelector("dialog").innerText.includes("Make one invitation")')),
    )
    change(15)
    await b.has('Sending is paused', 'dialog')
    await b.has('Let Robin know', 'dialog')
    change(2048, 1)
    await b.has('Recovering.', 'dialog')
    change(2048, 23)
    await b.has('Working normally', 'dialog')
    await a.has('Make one invitation', 'dialog')
    await a.closeModal()
    await status(a)
    await a.button('Stop being the contact')
    await b.has('Ask the person who invited you', 'dialog')
    assert.equal(posts(), sent)
    assert.equal(r.net.tip, before)
    assert.equal(r.net.events.size, 2)
    await a.clean()
    await b.clean()
  },
)

test(
  'capacity updates preserve chat focus, text selection, attachments and drafts through recovery',
  options,
  async (t) => {
    const { a, b, r, change } = await pair(t)
    await status(a)
    await a.button('Be the service contact')
    await a.has('You’re the service contact', 'dialog')
    await a.closeModal()
    for (const p of [a, b]) await p.button('Messages')
    await connectRelay(a, b, r)
    await b.button('Message')
    await b.fill('text', 'A message in progress')
    await b.has('Draft saved', 'dialog')
    await b.js(
      'globalThis.draft=document.querySelector("dialog [name=text]");draft.focus();draft.setSelectionRange(2,10)',
    )
    change(170)
    await signal(b, 'Files and invites paused')
    assert.ok(
      await b.js(
        'draft===document.activeElement && draft.selectionStart===2 && draft.selectionEnd===10',
      ),
    )
    await b.snap('status-chat')
    await fits(b)
    await b.button('Photo')
    await b.has('Open conversation', 'dialog')
    await b.button('Open conversation')
    assert.equal(
      await b.js('document.querySelector("dialog [name=text]").value'),
      'A message in progress',
    )
    change(50)
    await signal(b, 'Chat has priority')
    await b.button('Send message')
    await b.has('A message in progress', '.bubbles')
    await b.fill('text', 'Hold this for later')
    change(12)
    await signal(b, 'Sending is paused')
    const before = r.net.tip
    await b.button('Send message')
    await b.has('Keep your drafts', 'dialog')
    assert.equal(r.net.tip, before)
    await b.button('Back')
    assert.equal(
      await b.js('document.querySelector("dialog [name=text]").value'),
      'Hold this for later',
    )
    change(2048, 24)
    await b.wait('document.querySelector("dialog [data-service-notice]")?.hidden')
    await photo(b)
    change(220)
    await signal(b, 'Files and invites paused')
    await b.button('Send photo')
    await b.has('Files and invites paused', 'dialog')
    assert.equal(r.stats().mediaFiles, 0)
    await b.button('Back')
    assert.equal(
      await b.js('document.querySelector("[name=caption]").value'),
      'Near the old station',
    )
    assert.equal(await b.js('document.querySelector("[name=alt]").value'), 'A quiet place to meet')
    change(2048, 12)
    await b.wait('document.querySelector("dialog [data-service-notice]")?.hidden')
    await b.button('Send photo')
    await b.has('A quiet place to meet', '.bubbles')
    assert.equal(r.stats().mediaFiles, 1)
    assert.equal(
      await b.js('document.querySelector("dialog [name=text]").value'),
      'Hold this for later',
    )
    await audio(b)
    await b.button('Voice note')
    await b.button('Start recording')
    await b.has('Stop recording', 'dialog')
    change(245)
    await signal(b, 'Files and invites paused')
    await b.wait('document.querySelector("[role=timer]")?.textContent.startsWith("1s")')
    await b.button('Stop recording')
    await silent(b)
    await ready(b)
    await b.fill('caption', 'This recording kept going')
    change(2048, 12)
    await b.wait('document.querySelector("dialog [data-service-notice]")?.hidden')
    await b.button('Send voice note')
    await b.has('This recording kept going', '.bubbles')
    assert.equal(r.stats().mediaFiles, 2)
    await b.clean()
  },
)
