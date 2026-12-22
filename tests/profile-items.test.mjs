// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { connectRelay, connect, tab, transfer } from './flows.mjs'
import { fixture } from './browser.mjs'
import { onRelay, peopleSite, profileOf } from './people-site.mjs'

const menu = 'Relationships, pets & communities'
async function desk(p) {
  await p.button('Profile')
  await p.button(menu)
}
async function fits(p) {
  assert.equal(
    await p.js(
      'document.querySelector("dialog").scrollWidth <= document.querySelector("dialog").clientWidth+1',
    ),
    true,
  )
}
async function card(p, pet, name) {
  await desk(p)
  await p.button(pet ? 'Add a pet' : 'Start a community')
  await p.fill('cardName', name)
  await p.fill('about', pet ? 'A cat with white toes.' : 'Walks on Thursday')
  await p.button(pet ? 'Add to my profile' : 'Create community')
  await p.has(name, 'dialog h2')
}
async function sent(p) {
  await p.button('Send invitation')
  await p.has('Waiting for', 'dialog')
  await p.button('Done')
}
async function invite(from, who, pet = false) {
  await from.button(pet ? 'Invite another caregiver' : 'Invite a member')
  await from.button('Choose ' + who)
  await from.has(who + '’s role', 'dialog')
  await sent(from)
}
async function accept(p, text) {
  await p.button('Review profile invitation')
  await p.has(text, '.bondPreview')
  await fits(p)
  await p.button('Accept and publish')
  await p.has('Added to your profile', 'dialog')
  await p.button('View my profile')
}
test(
  'both people preview asymmetric family roles before publication and either can remove them',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Adrian'),
      b = await open('Lina')
    await connectRelay(a, b, r)
    await desk(a)
    await a.button('Add a relationship')
    await a.button('Choose Lina')
    await a.wait('!!document.querySelector("select[name=relationship]")')
    await a.js(
      '(()=>{const s=document.querySelector("[name=relationship]");s.value="2";s.dispatchEvent(new Event("change"))})()',
    )
    await a.fill('toRole', 'Daughter')
    await a.fill('fromRole', 'Dad')
    await a.has('Daughter', '.bondPreview')
    await a.snap('family-preview')
    await fits(a)
    await a.button('Who can read the invitation?')
    await a.has('You', 'dialog')
    await a.has('Lina', 'dialog')
    await a.button('Back to invitation')
    await sent(a)
    const records = () => JSON.stringify([...r.net.events.values()])
    assert.ok(!records().includes('Daughter'))
    await b.button('Review profile invitation')
    await b.has('Dad', '.bondPreview')
    await b.snap('accept-relationship')
    await b.has('Daughter', '.bondPreview')
    await b.button('Accept and publish')
    await b.button('View my profile')
    await b.has('Dad', '.profileBonds')
    await a.has('Daughter', '.profileBonds')
    assert.ok(records().includes('Daughter'))
    await b.button('Open Adrian · Dad')
    await b.button('Remove relationship')
    await b.button('Remove')
    await b.has('Removed', 'dialog')
    await a.wait(
      '!!document.querySelector(".profileBonds") && !document.querySelector(".profileBonds").innerText.includes("Daughter")',
    )
    assert.ok([...r.net.edges.values()].every((v) => v.size === 1))
    await a.clean()
    await b.clean()
  },
)
test(
  'two shared cats have one card each, no accounts, and a caregiver can leave just one',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Laurel'),
      b = await open('Emery')
    await connectRelay(a, b, r)
    for (const name of ['Dot', 'Pip']) {
      await card(a, true, name)
      await invite(a, 'Emery', true)
    }
    await b.button('Review profile invitations')
    await b.has('Pip · Caregiver', 'dialog')
    await b.has('Dot · Caregiver', 'dialog')
    await b.snap('two-pets')
    await b.button('Open From Laurel · Pip · Caregiver')
    await b.has('Pip', '.bondPreview')
    await b.button('Accept and publish')
    await b.button('View my profile')
    await b.has('Pip', '.profileBonds')
    await accept(b, 'Dot')
    await b.has('Dot', '.profileBonds')
    await a.wait('document.querySelectorAll(".profile [data-card]").length===2')
    const ids = '[...document.querySelectorAll(".profile [data-card]")].map(el=>el.dataset.card)'
    assert.deepEqual(await a.js(ids), await b.js(ids))
    assert.equal(r.net.people.size, 2)
    await b.snap('family-pets')
    await b.button('Open Pip · Caregiver')
    await b.has('Laurel', '.cardPeople')
    await b.has('Emery', '.cardPeople')
    await b.snap('shared-cat')
    await b.button('Message caregivers')
    await b.button('Open conversation')
    await b.has('Laurel', 'dialog h2')
    await b.closeModal()
    await b.button('Open Pip · Caregiver')
    await b.button('Remove from my profile')
    await b.button('Remove')
    await b.button('Done')
    await b.wait('document.querySelectorAll(".profile [data-card]").length===1')
    await b.has('Dot', '.profileBonds')
    assert.equal((await a.js(ids)).length, 2)
    await a.button('Open Pip · Caregiver')
    await a.button('Remove this pet')
    await a.button('Remove')
    await a.button('Done')
    await a.wait('document.querySelectorAll(".profile [data-card]").length===1')
    await a.clean()
    await b.clean()
  },
)
test(
  'a community supplies an exact, reviewed group for chat and letters, independent of later membership',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Jess'),
      b = await open('Lee'),
      c = await open('Tracy')
    await connectRelay(a, b, r)
    await connectRelay(b, c, r)
    await card(a, false, 'River walks')
    await invite(a, 'Lee')
    await accept(b, 'River walks')
    await a.button('Open River walks · Member')
    await invite(a, 'Tracy')
    await accept(c, 'River walks')
    await a.button('Messages')
    await a.button('Message a community or caregivers')
    await a.button('Open River walks · 3 people including you')
    await a.has('Tracy', 'dialog')
    await a.has('Lee', 'dialog')
    await a.snap('review-community')
    await fits(a)
    await a.button('Open conversation')
    await a.has('River walks', 'dialog h2')
    await a.fill('text', 'Where do we meet?')
    await a.button('Send message')
    await a.has('Where do we meet?', '.bubbles')
    await a.button('Letter')
    await a.fill('subject', 'Trail plan')
    await a.fill('text', 'Start at the stone bridge, follow the river.')
    await a.button('Send letter')
    await a.has('Trail plan', '.privateLetter')
    await a.closeModal()
    await c.button('Open River walks · Member')
    await c.button('Leave community')
    await c.button('Remove')
    await c.button('Done')
    await a.button('Profile')
    await a.button('Open River walks · Member')
    await a.button('Message members')
    await a.wait('document.querySelectorAll(".groupPicker input").length===1')
    await a.button('Open conversation')
    await a.has('Lee', 'dialog h2')
    assert.ok(
      !(await a.js('document.querySelector("dialog").innerText.includes("Where do we meet?")')),
    )
    await a.closeModal()
    await c.button('Messages')
    await c.click('.openChat')
    await c.has('Where do we meet?', '.bubbles')
    await c.click('dialog .privateLetter summary')
    await c.has('Start at the stone bridge', 'dialog')
    assert.equal(r.net.people.size, 3)
    assert.equal(
      [...r.net.edges.values()].reduce((sum, v) => sum + v.size, 0),
      4,
    )
    for (const p of [a, b, c]) await p.clean()
  },
)

test('declining a private relationship after a manual exchange leaves its wording unpublished', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Toni')
  await b.enroll('Julian')
  await connect(a, b)
  await profileOf(a, 'Julian')
  await a.button('Add a relationship')
  await a.fill('fromRole', 'Childhood friend')
  await a.fill('toRole', 'Chess teacher')
  await a.button('Send invitation')
  await a.has('Saved here. Share an update', 'dialog')
  await a.button('Done')
  await transfer(a, b)
  await b.button('Review profile invitation')
  await b.has('Childhood friend', '.bondPreview')
  await b.button('Decline invitation')
  await b.button('Decline invitation')
  await b.has('Invitation declined', 'dialog')
  await b.button('Done')
  await transfer(b, a)
  await desk(a)
  await a.has('Share a relationship once you both agree', 'dialog')
  assert.ok(
    !(await a.js('document.querySelector("dialog").innerText.includes("Waiting for a reply")')),
  )
  await a.closeModal()
  await a.button('Account and settings')
  await a.button('Exchange updates')
  const raw = await a.packet()
  for (const text of ['Chess teacher', 'Childhood friend']) assert.ok(!raw.includes(text))
  await a.clean()
  await b.clean()
})

test('the isolated demo leads from a shared household to the existing walking group without delivering anything', async (t) => {
  const site = await fixture(t)
  const p = await tab(site, { width: 320, height: 750 })
  await p.go('/mock/')
  await p.ready()
  await p.button('Profile')
  await p.has('Sunday photo walk', '.profileBonds')
  await p.snap('profile-pets-demo')
  await p.button('Open Dot · Caregiver')
  await p.has('Maya', '.cardPeople')
  await p.closeModal()
  await p.button('Open Sunday photo walk · Member')
  await p.button('Message members')
  await p.has('already have a conversation', 'dialog .notice')
  await p.button('Open conversation')
  await p.has('A short route by the bay', 'dialog')
  await fits(p)
  await p.closeModal()
  await p.clean()
})
