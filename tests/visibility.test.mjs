// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { tab, connectRelay } from './flows.mjs'
import { readAuthor } from '../docs/protocol/author.js'
import { fixture } from './browser.mjs'
import { choosePhoto } from './chat-media.mjs'
import { onRelay, peopleSite, profileOf } from './people-site.mjs'

const q = JSON.stringify
async function select(p, name, value) {
  const target = 'document.querySelector("dialog[open] select[name=' + name + ']")'
  await p.wait('!!' + target)
  await p.js(
    '(()=>{const f=' +
      target +
      ';f.value=' +
      q(value) +
      ';if(!f.value) throw Error("Missing choice"); f.dispatchEvent(new Event("change",{bubbles:true}))})()',
  )
}
const audience = (p, v) => select(p, 'audience', v)
const done = (p) => p.wait('!document.querySelector("dialog[open]")')
const contents = (p, selector = 'body') =>
  p.js('document.querySelector(' + q(selector) + ').innerText')
async function fits(p) {
  assert.equal(
    await p.js(
      'document.querySelector("dialog").scrollWidth <= document.querySelector("dialog").clientWidth + 1',
    ),
    true,
  )
}
const wire = (r) => JSON.stringify([...r.net.events.values()])
const postText = (p, text) => p.has(text, 'article.post .postText')
const item = async (p) => {
  await p.wait('!!document.querySelector("dialog .privacyItems [name=item]")')
  await p.click('dialog [name=allItems]')
  await p.button('Review changes')
  await p.has('What would you like to do?', 'dialog')
}
const desk = async (p) => {
  await p.button('Profile')
  await p.button('Relationships, pets & communities')
}

test('a phone keeps an Only me draft after a temporary default ends and can review and change the post', async (t) => {
  const a = await tab(await fixture(t), { width: 320, height: 560 })
  await a.enroll('Kira')
  await a.button('Profile')
  await a.button('Privacy')
  await a.button('Change default')
  await audience(a, 'self')
  await select(a, 'duration', '3600000')
  await a.button('Save default')
  await a.has('then Public', 'dialog')
  await a.closeModal()
  await a.button('Home')
  await a.button('Write a post')
  await a.fill('text', 'Later this afternoon')
  await a.has('Draft saved privately', 'dialog')
  await a.has('Save for me', 'dialog')
  await fits(a)
  await a.snap('privacy-only-me')
  await a.closeModal()
  await a.button('Profile')
  await a.button('Privacy')
  await a.button('Change default')
  await a.button('End temporary default')
  await a.has('Public', 'dialog')
  await a.closeModal()
  await a.button('Home')
  await a.button('Drafts')
  await a.button('Continue post')
  await a.button('Save for me')
  await postText(a, 'Later this afternoon')
  await a.button('Post options')
  assert.doesNotMatch(await contents(a, 'dialog'), /reading copy/i)
  await a.button('Change audience')
  await audience(a, 'public')
  await a.has('People can keep earlier copies', 'dialog')
  await fits(a)
  await a.snap('privacy-review')
  await a.button('Share publicly')
  await done(a)
  await postText(a, 'Later this afternoon')
  await a.button('Post options')
  await a.has('Save a reading copy', 'dialog')
  await a.clean()
})

test(
  'manual sharing reaches a chosen two-step reader, with private replies and no writer-page export',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Alex'),
      b = await open('Briar'),
      c = await open('Casey')
    await connectRelay(a, b, r)
    await connectRelay(b, c, r)
    await a.button('Write a post')
    await a.fill('text', 'Only for the librarian')
    await audience(a, 'custom')
    await a.click('dialog [name=reader][aria-label=Casey]')
    await a.has('1 person can see this', 'dialog')
    await a.has('Draft saved privately', 'dialog')
    await fits(a)
    await a.snap('privacy-list')
    await a.button('Share post')
    await postText(c, 'Only for the librarian')
    assert.doesNotMatch(await contents(b), /Only for the librarian/)
    await c.button('Open 0 replies')
    await c.fill('reply', 'Shelved under fiction')
    await c.button('Post reply')
    await c.has('Shelved under fiction', 'dialog .comment')
    await a.button('Open 1 reply')
    await a.has('Shelved under fiction', 'dialog .comment')
    await a.closeModal()
    assert.doesNotMatch(wire(r), /Only for the librarian|Shelved under fiction/)
    await a.button('Profile')
    await a.button('Share my posts')
    assert.doesNotMatch(await contents(a, 'dialog'), /Only for the librarian/)
    await a.closeModal()
    await a.button('Privacy')
    await a.wait('!!document.querySelector("dialog .privacyItems [name=item]")')
    const reader = (name) => [...r.net.people.values()].find((p) => p.name === name).id
    await select(a, 'sharedWith', reader('Briar'))
    await a.has('Nothing matches these filters', 'dialog')
    await select(a, 'sharedWith', reader('Casey'))
    await a.has('Only for the librarian', 'dialog .privacyItems')
    await fits(a)
    await a.snap('privacy-by-reader')
    await item(a)
    await audience(a, 'direct')
    await a.button('Save changes')
    await done(a)
    await postText(b, 'Only for the librarian')
    await c.has('no longer available', 'dialog')
    assert.doesNotMatch(await contents(c), /Only for the librarian|Shelved under fiction/)
    assert.doesNotMatch(wire(r), /Only for the librarian|Shelved under fiction/)
    for (const p of [a, b, c]) await p.clean()
  },
)

test(
  'a restricted pet photo, bio and separate detail share a small-screen bulk editor and stay encrypted on the relay',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Mara'),
      b = await open('Noel')
    await connectRelay(a, b, r)
    await a.button('Profile')
    await a.button('Edit profile')
    await a.fill('bio', 'Weekend gardener')
    await audience(a, 'direct')
    await a.button('Save profile')
    await a.has('Weekend gardener', '.profile')
    await a.button('Add a detail')
    await a.fill('label', 'Hometown')
    await a.fill('text', 'La Conner')
    await audience(a, 'self')
    await a.button('Add to my profile')
    await a.has('La Conner', '.profile')
    await desk(a)
    await a.button('Add a pet')
    await a.fill('cardName', 'Lentil')
    await audience(a, 'direct')
    await a.button('Add to my profile')
    await a.has('Lentil', 'dialog h2')
    await a.button('Add a photo')
    await a.wait('!!document.querySelector("dialog input[type=file]")')
    await choosePhoto(a)
    await a.fill('caption', 'By the flowerbeds')
    await fits(a)
    await a.snap('privacy-photo')
    assert.equal(
      await a.js('!!document.querySelector("dialog [name=audience] option[value=public]")'),
      false,
    )
    await a.button('Share photo and add to pet')
    await a.wait('document.querySelector("dialog .petPicture img")?.naturalWidth > 0', 25000)
    await a.closeModal()
    await profileOf(b, 'Mara')
    await b.has('Weekend gardener', 'dialog')
    await b.has('Lentil', 'dialog .profileBonds')
    assert.doesNotMatch(await contents(b, 'dialog'), /La Conner/)
    await b.button('Open Lentil · Caregiver')
    await b.wait('document.querySelector("dialog .petPicture img")?.naturalWidth > 0')
    await a.button('Privacy')
    await a.has('Lentil', 'dialog')
    await fits(a)
    await a.snap('privacy-manage')
    await item(a)
    await select(a, 'action', '3600000')
    await a.button('Hide temporarily')
    await done(a)
    await b.has('no longer available', 'dialog')
    await b.closeModal()
    await a.button('Privacy')
    await a.has('Hidden until', 'dialog')
    await item(a)
    await a.button('Show again')
    await done(a)
    await profileOf(b, 'Mara')
    await b.has('Lentil', 'dialog .profileBonds')
    await a.button('Privacy')
    await item(a)
    await audience(a, 'self')
    await a.button('Save changes')
    await done(a)
    await b.wait('!document.querySelector("dialog").innerText.includes("Lentil")')
    assert.doesNotMatch(
      await contents(b, 'dialog'),
      /Lentil|Weekend gardener|By the flowerbeds|La Conner/,
    )
    assert.doesNotMatch(wire(r), /Lentil|Weekend gardener|By the flowerbeds|La Conner|data:image/)
    for (const p of [a, b]) await p.clean()
  },
)

test(
  'both people can agree to a private relationship, then either can end it',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Aspen'),
      b = await open('Birch'),
      c = await open('Cedar')
    await connectRelay(a, b, r)
    await connectRelay(a, c, r)
    await desk(a)
    await a.button('Add a relationship')
    await a.button('Choose Birch')
    await select(a, 'relationship', '2')
    await a.fill('fromRole', 'Family archivist')
    await a.fill('toRole', 'Family historian')
    await audience(a, 'pair')
    await a.button('Send invitation')
    await a.has('Waiting for', 'dialog')
    await a.button('Done')
    await b.button('Review profile invitation')
    await b.has('Family archivist', '.bondPreview')
    await b.has('Just the two of you', 'dialog')
    await fits(b)
    await b.snap('privacy-relationship')
    await b.button('Accept and share')
    await b.button('View my profile')
    await b.has('Family archivist', '.profileBonds')
    await a.has('Family historian', '.profileBonds')
    await profileOf(c, 'Aspen')
    await c.has('Add a relationship', 'dialog')
    assert.doesNotMatch(await contents(c, 'dialog'), /Family historian|Family archivist/)
    assert.doesNotMatch(wire(r), /Family historian|Family archivist/)
    await a.button('Open Birch · Family historian')
    await a.button('Remove relationship')
    await a.button('Remove')
    await a.has('Removed', 'dialog')
    await b.wait(
      '!!document.querySelector(".profileBonds") && !document.querySelector(".profileBonds").innerText.includes("Family archivist")',
    )
    for (const p of [a, b, c]) await p.clean()
  },
)

test(
  'a pet, its caregiver and that person’s photo each keep their own readers',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Eden'),
      b = await open('Finley'),
      c = await open('Gale')
    await connectRelay(a, b, r)
    await connectRelay(a, c, r)
    await desk(a)
    await a.button('Add a pet')
    await a.fill('cardName', 'Rutabaga')
    await audience(a, 'direct')
    await a.has('2 people can see', 'dialog')
    await a.button('Add to my profile')
    await a.button('Invite another caregiver')
    await a.button('Choose Finley')
    await a.has('Finley’s role', 'dialog')
    await a.fill('role', 'Cat sitter')
    assert.equal(await a.js('document.querySelector("dialog [name=audience]").value'), 'pair')
    assert.equal(
      await a.js('!!document.querySelector("dialog [name=audience] option[value=public]")'),
      false,
    )
    await a.button('Send invitation')
    await a.has('Waiting for', 'dialog')
    await a.button('Done')
    await b.button('Review profile invitation')
    await b.has('Rutabaga', '.bondPreview')
    await b.button('Accept and share')
    await b.button('View my profile')
    await b.button('Open Rutabaga · Cat sitter')
    await b.button('Add a photo')
    await b.wait('!!document.querySelector("dialog input[type=file]")')
    await choosePhoto(b)
    await b.fill('caption', 'Waiting at the door')
    await b.has('1 person can see', 'dialog')
    await b.button('Share photo and add to pet')
    await b.wait('document.querySelector("dialog .petPicture img")?.naturalWidth > 0', 25000)
    await a.button('Open Rutabaga · Caregiver')
    await a.has('Cat sitter', '.cardPeople')
    await a.wait('document.querySelector("dialog .petPicture img")?.naturalWidth > 0', 25000)
    await profileOf(c, 'Eden')
    await c.button('Open Rutabaga · Caregiver')
    await c.has('Eden', '.cardPeople')
    assert.doesNotMatch(await contents(c, 'dialog'), /Finley|Cat sitter|Waiting at the door/)
    assert.equal(await c.js('!!document.querySelector("dialog .petPicture")'), false)
    assert.doesNotMatch(wire(r), /Rutabaga|Cat sitter|Waiting at the door|data:image/)
    await b.button('Remove from my profile')
    await b.button('Remove')
    await b.has('Removed', 'dialog')
    await a.wait(
      '!!document.querySelector(".cardPeople") && !document.querySelector(".cardPeople").innerText.includes("Cat sitter")',
    )
    assert.equal(await a.js('!!document.querySelector("dialog .petPicture")'), false)
    for (const p of [a, b, c]) await p.clean()
  },
)

test(
  'temporary exceptions only keep current readers, and public editions honor hidden items',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Dana'),
      b = await open('Eli'),
      c = await open('Fran')
    await connectRelay(a, b, r)
    await connectRelay(b, c, r)
    await a.button('Profile')
    await a.button('Edit profile')
    await a.fill('bio', 'Sailing on Sundays')
    await a.button('Save profile')
    await a.has('Sailing on Sundays', '.profile')
    await a.button('Home')
    await a.button('Write a post')
    await a.fill('text', 'Leaving on the next tide')
    await a.button('Post publicly')
    for (const p of [a, b, c]) await postText(p, 'Leaving on the next tide')
    await a.button('Profile')
    await a.button('Privacy')
    await item(a)
    await select(a, 'action', '86400000')
    await audience(a, 'direct')
    await a.has('1 person included', 'dialog')
    await fits(a)
    await a.snap('privacy-temporary')
    await a.button('Limit temporarily')
    await done(a)
    await a.has('Limited until', '.profile')
    await c.wait('!document.body.innerText.includes("Leaving on the next tide")')
    await postText(b, 'Leaving on the next tide')
    await profileOf(c, 'Dana')
    await c.has('Add a relationship', 'dialog')
    assert.doesNotMatch(await contents(c, 'dialog'), /Sailing on Sundays/)
    await profileOf(b, 'Dana')
    await b.has('Sailing on Sundays', 'dialog')
    await a.button('Share my posts')
    await a.has('No public posts to choose from', 'dialog')
    assert.doesNotMatch(await contents(a, 'dialog'), /Sailing on Sundays|Leaving on the next tide/)
    const prepare = async () => {
      await a.button('Prepare writer page')
      await a.has('Your writer page is ready', 'dialog')
      const link = await a.js('document.querySelector("[name=writerLink]").value')
      await a.closeModal()
      return readAuthor(new URL(link).hash.slice(8))
    }
    const first = await prepare()
    assert.equal(first.profile.bio, '')
    assert.deepEqual(first.posts, [])
    await a.button('Privacy')
    await item(a)
    await a.button('Show again')
    await done(a)
    await c.has('Sailing on Sundays', 'dialog')
    await a.button('Share my posts')
    await a.click('dialog [name=includeBio]')
    await a.click('dialog [name=selection]')
    const second = await prepare()
    assert.equal(second.profile.bio, '')
    assert.equal(second.posts[0].body.text, 'Leaving on the next tide')
    for (const p of [a, b, c]) await p.clean()
  },
)

test(
  'a person who accepted a shared role can limit it from Privacy and restore it later',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Robin'),
      b = await open('Sage'),
      c = await open('Taylor')
    await connectRelay(a, b, r)
    await connectRelay(a, c, r)
    await desk(a)
    await a.button('Add a relationship')
    await a.button('Choose Sage')
    await select(a, 'relationship', '6')
    await audience(a, 'network')
    await a.button('Send invitation')
    await a.has('Waiting for', 'dialog')
    await a.button('Done')
    await b.button('Review profile invitation')
    await b.has('Who would see this · 3', 'dialog')
    await b.has('Taylor', 'dialog .readerList')
    await b.button('Accept and share')
    await b.button('View my profile')
    await profileOf(c, 'Robin')
    await c.has('Housemate', 'dialog .profileBonds')
    await b.button('Privacy')
    await select(b, 'kind', 'agreement')
    await b.has('Robin · Housemate', 'dialog .privacyItems')
    await fits(b)
    await item(b)
    await b.has('Review agreement', 'dialog')
    assert.equal(
      await b.js('!!document.querySelector("dialog [name=action] option[value=change]")'),
      false,
    )
    await b.snap('privacy-shared')
    await b.button('Hide temporarily')
    await done(b)
    await c.wait('!document.querySelector("dialog").innerText.includes("Housemate")')
    await a.has('Housemate', '.profileBonds')
    await b.button('Privacy')
    await b.has('Hidden until', 'dialog')
    await item(b)
    await b.button('Show again')
    await done(b)
    await c.has('Housemate', 'dialog .profileBonds')
    assert.doesNotMatch(wire(r), /Housemate/)
    for (const p of [a, b, c]) await p.clean()
  },
)

test('using a restricted place in a new post does not silently prefill it for public sharing', async (t) => {
  const p = await tab(await fixture(t), { width: 340, height: 740 })
  await p.enroll('Basil')
  await p.button('Write a post')
  await p.fill('text', 'Meet at the side door')
  await p.button('Add a place')
  await p.fill('place', 'Back garden')
  await audience(p, 'self')
  await p.button('Save for me')
  await postText(p, 'Meet at the side door')
  await p.button('Back garden')
  await p.button('Share a tip')
  await p.has('This name may be private', 'dialog')
  assert.equal(await p.js('document.querySelector("dialog [name=audience]").value'), 'self')
  assert.equal(await p.js('document.querySelector("dialog [name=place]").value'), 'Back garden')
  await audience(p, 'public')
  await p.has('any place or topic you include public', 'dialog')
  await p.clean()
})

test(
  'an older host receives no partial change and an upgrade lets the same review finish',
  onRelay,
  async (t) => {
    const { site, open, r } = await peopleSite(t)
    let older = true
    const writes = []
    site.server.prependListener('request', (req, res) => {
      if (!req.url.startsWith('/v1/events')) return
      if (req.method === 'POST') writes.push(req.url)
      if (older && req.method === 'GET') {
        const set = res.setHeader.bind(res)
        res.setHeader = (name, value) =>
          name.toLowerCase() === 'llap-series' ? res : set(name, value)
      }
    })
    const a = await open('Ash')
    await a.button('Write a post')
    await a.fill('text', 'Back by the ferry')
    await a.button('Post publicly')
    await postText(a, 'Back by the ferry')
    const tip = r.net.tip
    const post = [...r.net.events.values()].find((e) => e.body.type === 'post')
    writes.length = 0
    await a.button('Profile')
    await a.button('Privacy')
    await item(a)
    await audience(a, 'self')
    await a.button('Save changes')
    await a.has('Your host needs an update', 'body')
    assert.equal(r.net.tip, tip)
    assert.deepEqual(writes, [])
    assert.equal(r.net.removed.has(post.id), false)
    older = false
    await a.button('Save changes')
    await done(a)
    assert.deepEqual(writes, ['/v1/events?series=1'])
    assert.ok(r.net.removed.has(post.id))
    await a.has('Only me', 'article')
    await a.clean()
  },
)
