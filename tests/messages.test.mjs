// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, connect, phrase, transfer } from './flows.mjs'
async function selectGroup(a, name) {
  await a.button('Messages')
  await a.button('New group')
  await a.fill('group', name)
  await a.click('.pickPerson:nth-child(1) input')
  await a.click('.pickPerson:nth-child(2) input')
  await a.button('Start conversation')
  await a.has(name, 'dialog')
}
const openGroup = async (p) => {
  await p.button('Messages')
  await p.wait('!!document.querySelector(".openChat .groupFace")')
  await p.click('.openChat:has(.groupFace)')
}
test('one thread for an exact group carries a draft, a long letter and a short reply', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site),
    c = await tab(site)
  await a.enroll('Jess')
  await b.enroll('Toni')
  await c.enroll('Lynn')
  await connect(a, b)
  await connect(a, c)
  await selectGroup(a, 'Birdwalk')
  await a.button('Who can read this?')
  assert.equal(await a.js('document.querySelectorAll("dialog details.localSetup").length'), 3)
  await a.click('dialog details.localSetup summary')
  await a.has('Original device', 'dialog')
  await a.button('Back to conversation')
  await a.fill('text', 'Can we meet at the tall tree?')
  await a.button('Letter')
  assert.equal(
    await a.js('document.querySelector("[name=text]").value'),
    'Can we meet at the tall tree?',
  )
  await a.fill('subject', 'Trail plan')
  const letter =
    'Can we meet at the tall tree?\n\n' +
    'Notes on the route.\n'.repeat(140) +
    'At the old red barn.'
  await a.fill('text', letter)
  await a.button('Message')
  await a.has('Switch to Letter', 'dialog')
  assert.ok(await a.js('document.querySelector("dialog [type=submit]").disabled'))
  await a.button('Letter')
  await a.has('Draft saved', 'dialog')
  await a.closeModal()
  await a.go()
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.ready()
  await openGroup(a)
  assert.equal(await a.js('document.querySelector("dialog [name=subject]").value'), 'Trail plan')
  assert.equal(await a.js('document.querySelector("dialog [name=text]").value'), letter)
  await a.button('Save to chat')
  await a.has('Trail plan', 'dialog .privateLetter')
  await a.closeModal()
  await transfer(a, b)
  await openGroup(b)
  await b.has('Birdwalk', 'dialog')
  await b.click('dialog .privateLetter summary')
  await b.has('At the old red barn.', 'dialog')
  await b.button('Reply')
  assert.equal(await b.js('document.querySelector("dialog [name=subject]").value'), 'Trail plan')
  await b.button('Message')
  await b.fill('text', 'I’ll bring binoculars.')
  await b.button('Save to chat')
  await b.has('I’ll bring binoculars.', 'dialog')
  await b.closeModal()
  await transfer(b, c)
  await openGroup(c)
  await c.has('I’ll bring binoculars.', 'dialog')
  await c.has('In reply to Jess', 'dialog')
  await c.has('Trail plan', 'dialog')
  await c.closeModal()
  await c.button('Message')
  assert.equal(
    await c.js('document.querySelector("dialog").innerText.includes("binoculars")'),
    false,
  )
  await c.clean()
  await b.clean()
  await a.clean()
})
test('the sample lets a reader inspect a letter, switch modes and start a different group', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.go('/mock/')
  await a.ready()
  await a.button('Messages')
  await a.has('Sunday photo walk')
  await a.snap('inbox')
  await a.size(375, 850)
  await a.snap('inbox-mobile')
  await a.click('.openChat:has(.groupFace)')
  await a.has('A short route by the bay', 'dialog')
  await a.click('.privateLetter summary')
  await a.has('little film camera', 'dialog')
  await a.snap('chat-mobile')
  await a.button('Reading view')
  await a.has('little film camera', 'dialog .fullLetter')
  await a.button('Back')
  await a.button('Letter')
  await a.fill('text', 'another afternoon')
  await a.fill('subject', 'A new route')
  await a.has('Draft saved', 'dialog')
  for (const w of [320, 390, 720]) {
    await a.size(w, 820)
    assert.ok(
      await a.js(
        'document.querySelector("dialog").scrollWidth <= document.querySelector("dialog").clientWidth',
      ),
    )
  }
  await a.size(1366, 900)
  await a.snap('letter')
  await a.click('.chatMembers summary')
  await a.button('Choose a different group')
  await a.snap('choose-group')
  await a.click('.pickPerson input:not(:checked)')
  await a.button('Start conversation')
  await a.has('Write a message or a longer letter', '.chatStart')
  assert.equal(await a.js('document.querySelector("dialog [name=text]").value'), '')
  await a.clean()
})
