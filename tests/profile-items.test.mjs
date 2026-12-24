// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { connectRelay, connect, tab, transfer } from './flows.mjs'
import { fixture } from './browser.mjs'
import { choosePhoto } from './chat-media.mjs'
import { pair, privateSync } from './pair.mjs'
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
  assert.equal(await p.js('document.querySelector("dialog [name=about]").checkVisibility()'), false)
  await p.click('dialog .cardExtras summary')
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

async function selectPhoto(p, name) {
  await p.button('Add a photo')
  await p.has('Add a photo of ' + name, 'dialog h2')
  await p.wait('!!document.querySelector("dialog input[type=file]")')
  await choosePhoto(p)
  await p.has('creates a public post', 'dialog')
  await p.fill('caption', 'In the garden')
  await p.click('dialog details.localSetup summary')
  await p.fill('alt', 'Looking up at a tree')
  await fits(p)
}
async function publishPhoto(p, name) {
  await selectPhoto(p, name)
  await p.button('Post publicly and add photo')
  await p.wait('document.querySelector("dialog .petPicture img")?.naturalWidth > 0')
  await fits(p)
}
test(
  'a caregiver can add a public photo once and both profiles share the pet album',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Jo'),
      b = await open('Sandy')
    await connectRelay(a, b, r)
    await card(a, true, 'Dot')
    await invite(a, 'Sandy', true)
    await accept(b, 'Dot')
    await b.button('Open Dot · Caregiver')
    const publicPhotos = () =>
      [...r.net.events.values()].filter((e) => e.body.type === 'post' && e.body.image)
    const before = r.net.events.size
    await selectPhoto(b, 'Dot')
    await b.snap('pet-new-photo')
    assert.equal(r.net.events.size, before)
    await b.button('Back')
    assert.equal(publicPhotos().length, 0)
    await publishPhoto(b, 'Dot')
    assert.equal(publicPhotos().length, 1)
    assert.equal(publicPhotos()[0].body.alt, 'Looking up at a tree')
    assert.equal(publicPhotos()[0].body.text, 'In the garden')
    await b.snap('pet-album')
    await b.closeModal()
    for (const p of [a, b])
      await p.wait('document.querySelector(".profileBonds .petCover")?.naturalWidth > 0')
    await a.snap('profile-with-cover')
    assert.equal(
      (await a.js('document.querySelector(".petCover").src')) === publicPhotos()[0].body.image,
      true,
    )
    await a.button('Open Dot · Caregiver')
    await a.button('Open photo · Looking up at a tree')
    await a.has('Posted by Sandy', 'dialog')
    await a.has('In the garden', 'dialog')
    await a.click('dialog details.localSetup summary')
    await a.has('The public post stays', 'dialog')
    await a.button('Remove from pet')
    await a.has('Add a photo', 'dialog')
    await b.wait(
      '!!document.querySelector(".profileBonds [data-card]") && !document.querySelector(".profileBonds .petCover")',
    )
    assert.equal(publicPhotos().length, 1)
    assert.equal(r.net.removed.size, 0)
    await b.button('Open Dot · Caregiver')
    await b.button('Add a photo')
    await b.button('Choose photo · Looking up at a tree')
    await b.has('won’t post again', 'dialog')
    await b.button('Add to Dot')
    await b.wait('!!document.querySelector("dialog .petPicture")')
    await a.wait('!!document.querySelector("dialog .petPicture")')
    assert.equal(publicPhotos().length, 1)
    await b.button('Open photo · Looking up at a tree')
    await b.button('Open post')
    await b.button('Post options')
    await b.button('Hide this in the app')
    await a.wait(
      '!!document.querySelector(".cardPeople") && !document.querySelector("dialog .petPicture")',
    )
    assert.ok(r.net.removed.has(publicPhotos()[0].id))
    assert.equal(r.net.people.size, 2)
    await a.clean()
    await b.clean()
  },
)

test('a linked phone adds a pet photo and its original device receives the same post', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site, { width: 320, height: 650 })
  await a.enroll('Alex')
  await card(a, true, 'Pip')
  await a.closeModal()
  await pair(a, b)
  await b.button('Profile')
  await b.button('Open Pip · Caregiver')
  await publishPhoto(b, 'Pip')
  await b.closeModal()
  await privateSync(b, a)
  await a.button('Profile')
  await a.button('Open Pip · Caregiver')
  await a.button('Open photo · Looking up at a tree')
  await a.has('Posted by you', 'dialog')
  await a.closeModal()
  await a.button('Home')
  assert.equal(await a.js('document.querySelectorAll(".post .picture").length'), 1)
  await a.clean()
  await b.clean()
})

test(
  'a saved photo can finish joining a pet after interruption without uploading twice',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Taylor')
    await desk(a)
    await a.button('Add a pet')
    await a.fill('cardName', 'Pip')
    await a.snap('pet-create')
    await a.button('Add to my profile')
    await a.has('Add a photo', 'dialog')
    await selectPhoto(a, 'Pip')
    await a.js(`(()=>{
    const send=window.fetch
    let writes=0
    window.fetch = async function(url,init) {
      if(new URL(url,location.href).pathname==='/v1/events' && init?.method==='POST' && ++writes===2){
        window.fetch=send
        throw new TypeError('Failed to fetch')
      }
      return send(url,init)
    }
  })()`)
    await a.button('Post publicly and add photo')
    await a.has('The photo was posted', 'dialog')
    const count = () => [...r.net.events.values()].filter((e) => e.body.type === 'post').length
    assert.equal(count(), 1)
    await a.button('Add to Pip')
    await a.wait('!!document.querySelector("dialog .petPicture")')
    assert.equal(count(), 1)
    await a.closeModal()
    await card(a, true, 'Dot')
    await a.button('Add a photo')
    await a.wait('!!document.querySelector("dialog input[type=file]")')
    await choosePhoto(a)
    await a.has('You already posted this photo', 'dialog')
    await a.has('In the garden', 'dialog')
    await a.button('Add to Dot')
    await a.wait('!!document.querySelector("dialog .petPicture")')
    assert.equal(count(), 1)
    await a.closeModal()
    await a.wait('document.querySelectorAll(".profileBonds .petCover").length===2')
    await a.clean()
  },
)

test('hiding a post removes the pet preview for just that reader', onRelay, async (t) => {
  const { open, r } = await peopleSite(t)
  const a = await open('Riley'),
    b = await open('Max')
  await connectRelay(a, b, r)
  await card(a, true, 'Dot')
  await publishPhoto(a, 'Dot')
  await a.closeModal()
  await profileOf(b, 'Riley')
  await b.wait('!!document.querySelector("dialog .petCover")')
  await b.button('Open Dot · Caregiver')
  await b.has('People who care for', 'dialog')
  assert.doesNotMatch(await b.js('document.querySelector("dialog").innerText'), /Add a photo/)
  await b.button('Open photo · Looking up at a tree')
  await b.has('Posted by Riley', 'dialog')
  assert.doesNotMatch(await b.js('document.querySelector("dialog").innerText'), /Remove from pet/)
  await b.button('Open post')
  await b.button('Post options')
  await b.button('Hide this post on my device')
  await b.wait('!document.querySelector("dialog[open]")')
  await profileOf(b, 'Riley')
  await b.has('Dot', 'dialog .profileBonds')
  assert.equal(await b.js('!!document.querySelector("dialog .petCover")'), false)
  await b.button('Open Dot · Caregiver')
  await b.has('People who care for', 'dialog')
  assert.equal(await b.js('!!document.querySelector("dialog img")'), false)
  assert.equal(await a.js('!!document.querySelector(".profileBonds .petCover")'), true)
  await a.clean()
  await b.clean()
})
