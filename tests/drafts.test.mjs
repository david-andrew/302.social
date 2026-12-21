// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, connect, transfer } from './flows.mjs'
import { pair, privateSync, secondPhrase } from './pair.mjs'
import { localOnly, localSite, redirectLocal, turnOn, connected } from './rendezvous.mjs'

const open = async (p) => {
  await p.button('Messages')
  await p.button('Message')
}
const edit = async (p, text) => {
  await p.fill('text', text)
  await p.has('Draft saved', 'dialog')
}
const value = (p, text) =>
  p.wait('document.querySelector("dialog [name=text]")?.value===' + JSON.stringify(text))
const setup = async (site, live = false) => {
  const a = await tab(site),
    b = await tab(site),
    friend = await tab(site)
  if (live) for (const p of [a, b, friend]) await redirectLocal(p)
  await a.enroll('Mina')
  await friend.enroll('Yara')
  await connect(a, friend)
  await pair(a, b)
  return { a, b, friend }
}

test('two offline letters survive a lock, combine without sending and sync after review', async (t) => {
  const site = await fixture(t)
  const { a, b, friend } = await setup(site)
  for (const [p, text] of [
    [a, 'One idea for the walk.'],
    [b, 'The other idea for the walk.'],
  ]) {
    await open(p)
    await p.button('Letter')
    await p.fill('subject', 'Two stops')
    await edit(p, text)
    await p.closeModal()
  }
  const old = await privateSync(a, b)
  assert.ok(!old.includes('One idea for the walk.'))
  await b.go()
  await b.fill('password', secondPhrase)
  await b.button('Unlock')
  await b.ready()
  await b.button('Messages')
  await b.has('Review drafts from different devices', 'main')
  await b.click('.openChat')
  await b.has('Your devices have different drafts.', 'dialog')
  assert.ok(await b.js('!document.querySelector("dialog [type=submit]")'))
  await b.button('Review drafts')
  await b.has('Original device', 'dialog')
  await b.has('This device', 'dialog')
  await b.has('One idea for the walk.', 'dialog')
  await b.has('The other idea for the walk.', 'dialog')
  await b.size(375, 812)
  await b.snap('draft-versions')
  await b.button('Decide later')
  await b.button('Review drafts')
  await b.button('Combine in the editor')
  await b.wait('!!document.querySelector("dialog [name=text]")?.value')
  const merged = await b.js('document.querySelector("dialog [name=text]").value')
  assert.deepEqual(merged.split('\n\n').sort(), [
    'One idea for the walk.',
    'The other idea for the walk.',
  ])
  assert.equal(await b.js('document.querySelector("[name=subject]").value'), 'Two stops')
  assert.ok(await b.js('!document.querySelector(".bubbles")'))
  await b.closeModal()
  await b.size(1200, 900)
  await privateSync(b, a)
  await open(a)
  await value(a, merged)
  await a.button('Save to chat')
  await a.has('Two stops', '.bubbles')
  await a.closeModal()
  await transfer(a, friend)
  await open(friend)
  await friend.click('.privateLetter summary')
  await friend.has('One idea for the walk.', '.privateLetter')
  await friend.has('The other idea for the walk.', '.privateLetter')
  await privateSync(a, b)
  await open(b)
  await b.has('Two stops', '.bubbles')
  await value(b, '')
  assert.equal(await b.js('document.querySelectorAll(".privateLetter").length'), 1)
  for (const p of [a, b, friend]) await p.clean()
})

test(
  'live draft sync updates an already open editor and clears a sent draft on both devices',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const { a, b } = await setup(site, true)
    await turnOn(a, true)
    await turnOn(b, true)
    await connected(a)
    await connected(b)
    await open(a)
    await open(b)
    await edit(a, 'What about the south entrance?')
    await value(b, 'What about the south entrance?')
    await b.has('Draft updated on another device', 'dialog')
    await edit(b, 'Another idea is the south entrance.')
    await value(a, 'Another idea is the south entrance.')
    assert.ok(await a.js('!document.querySelector(".bubbles")'))
    await a.button('Send message')
    await a.has('Another idea is the south entrance.', '.bubbles')
    await b.has('Another idea is the south entrance.', '.bubbles')
    await value(b, '')
    await value(a, '')
    assert.ok(await b.js('!document.querySelector("dialog").innerText.includes("Review drafts")'))
    await a.clean()
    await b.clean()
  },
)
