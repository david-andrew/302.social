// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { choosePhoto } from './chat-media.mjs'
import { fixture } from './browser.mjs'
import { tab, connect, transfer, phrase } from './flows.mjs'
import { pair, privateSync } from './pair.mjs'

const value = (p, name) => p.js('document.querySelector("dialog [name=' + name + ']").value')
const stored = (p) => p.has('Draft saved privately', 'dialog')
const drafts = async (p) => {
  await p.button('Drafts')
  await p.has('Unpublished posts', 'dialog')
}

async function checkPhoto(p) {
  await choosePhoto(p)
  await p.wait('document.querySelector("dialog img.preview")?.naturalWidth>0')
  await p.fill('alt', 'A step-free entrance')
}

test('the short post form fits a small phone and never publishes a removed tag', async (t) => {
  const a = await tab(await fixture(t), { width: 320, height: 560 })
  await a.enroll('Kit')
  await a.button('Write a public post')
  await a.fill('text', 'Anyone for a walk?')
  await stored(a)
  const noTags = async () => {
    assert.ok(
      await a.js(`['topic','place'].every(name => {
      const input = document.querySelector('dialog [name='+name+']')
      return !input.checkVisibility() && !new FormData(input.form).has(name)
    })`),
    )
  }
  await noTags()
  assert.ok(
    await a.js(`(() => {
    const d = document.querySelector('dialog')
    return d.scrollHeight <= d.clientHeight + 1 && d.scrollWidth <= d.clientWidth &&
      d.querySelector('[type=submit]').getBoundingClientRect().bottom <= innerHeight &&
      !d.querySelector('.writingActions').open
  })()`),
  )
  await a.snap('writing-short-post')
  await a.click('dialog [aria-label="Add a place"]')
  await a.wait('document.activeElement.name === "place"')
  await a.fill('place', 'Old meeting spot')
  await a.click('dialog [aria-label="Add a topic"]')
  await a.wait('document.activeElement.name === "topic"')
  await a.fill('topic', 'Old topic')
  await stored(a)
  await a.click('dialog .writingActions summary')
  await a.button('Save draft')
  await a.wait('!document.querySelector("dialog[open]")')
  // A fixed bottom bar or a save notification can cover an otherwise
  // "visible" button. Hit test before the browser scrolls anything.
  await a.wait(`(() => {
    const button = document.querySelector('main .writingButton')
    if (!button) return false
    const box = button.getBoundingClientRect()
    return button.contains(document.elementFromPoint(box.x+box.width/2, box.y+box.height/2))
  })()`)
  await a.click('main .writingButton')
  await a.has('Unpublished posts', 'dialog')
  await a.button('Continue post')
  for (const name of ['place', 'topic']) {
    assert.ok(await a.js('document.querySelector("dialog [name=' + name + ']").checkVisibility()'))
    await a.button('Remove ' + name)
    assert.equal(await value(a, name), '')
  }
  await noTags()
  await stored(a)
  await a.closeModal()
  await drafts(a)
  await a.button('Continue post')
  await noTags()
  await a.button('Post publicly')
  await a.has('Anyone for a walk?', 'main article')
  assert.doesNotMatch(
    await a.js('document.querySelector("main article").innerText'),
    /Old meeting spot|Old topic/,
  )
  await a.button('Add a place')
  await a.wait('document.activeElement.name === "place"')
  await a.clean()
})

test('a new post survives locking and reopens as private text without publishing or restoring a photo', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.enroll('Page')
  await a.button('New post')
  await a.fill('text', 'Quiet place by the canal')
  await a.button('Add a topic')
  await a.fill('topic', 'Outdoors')
  await a.button('Add a place')
  await a.fill('place', 'Canal')
  await checkPhoto(a)
  await a.click('dialog .writingActions summary')
  await a.button('Save draft')
  await a.wait('!document.querySelector("dialog[open]")')
  assert.equal(await a.js('document.querySelectorAll("article[data-post]").length'), 0)
  await a.go('/')
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.ready()
  await a.size(375, 812)
  await a.snap('draft-home')
  await a.button('Saved')
  await drafts(a)
  await a.has('Quiet place by the canal', 'dialog')
  await a.snap('writing-list')
  await a.button('Continue post')
  await a.has('Photos stay out of drafts', 'dialog')
  assert.doesNotMatch(await a.js('document.querySelector("dialog").innerText'), /undefined/)
  assert.equal(await value(a, 'text'), 'Quiet place by the canal')
  assert.equal(await value(a, 'topic'), 'Outdoors')
  assert.equal(await value(a, 'place'), 'Canal')
  assert.equal(await value(a, 'alt'), 'A step-free entrance')
  assert.equal(await a.js('!!document.querySelector("dialog img.preview")'), false)
  await a.snap('writing-resume')
  await a.button('Post publicly')
  await a.has('Add the photo again or remove it', '.toast.problem')
  await a.click('.toast.problem')
  await a.button('Remove photo')
  await a.button('Post publicly')
  await a.has('Quiet place by the canal', 'main article')
  assert.equal(await a.js('document.querySelectorAll("article[data-post]").length'), 1)
  assert.equal(await a.js('document.querySelectorAll(".writingButton").length'), 0)
  await a.clean()
})

test('the root reply and a nested reply stay separate even if the editor changes during a save', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.enroll('Riley')
  await a.button('New post')
  await a.fill('text', 'Where shall we walk?')
  await a.button('Post publicly')
  await a.button('Open 0 replies')
  await a.fill('reply', 'The river route')
  await a.button('Post reply')
  await a.has('The river route', '.comment')
  await a.js(
    'globalThis.originalField = document.querySelector("dialog [name=reply]"); originalField.focus()',
  )
  await a.fill('reply', 'Top level draft')
  await stored(a)
  assert.equal(
    await a.js('document.activeElement===originalField && originalField.isConnected'),
    true,
  )
  await a.button('Reply')
  await a.has('Replying to Riley', 'dialog')
  assert.equal(await value(a, 'reply'), '')
  await a.fill('reply', 'Please meet by the bridge')
  await a.button('Collapse replies')
  assert.equal(await value(a, 'reply'), 'Top level draft')
  await a.button('Expand replies')
  await a.js('document.querySelector(".comment .ratings button:nth-of-type(3)").click()')
  assert.equal(await value(a, 'reply'), 'Please meet by the bridge')
  await a.button('Back to discussion')
  assert.equal(await value(a, 'reply'), 'Top level draft')
  await a.closeModal()
  await a.wait('document.querySelector(".writingButton")?.textContent.includes("2")')
  await drafts(a)
  await a.has('Top level draft', 'dialog')
  await a.has('Please meet by the bridge', 'dialog')
  await a.js(
    '[...document.querySelectorAll("dialog .draftChoice")].find(el=>el.innerText.includes("Please meet")).querySelector("button").click()',
  )
  await a.has('Replying to Riley', 'dialog')
  assert.equal(await value(a, 'reply'), 'Please meet by the bridge')
  await a.button('Post reply')
  await a.has('Please meet by the bridge', '.comment.indent')
  await a.closeModal()
  await a.button('Open 2 replies')
  assert.equal(await value(a, 'reply'), 'Top level draft')
  await a.click('dialog .writingActions summary')
  await a.button('Discard draft')
  await a.button('Keep editing')
  assert.equal(await value(a, 'reply'), 'Top level draft')
  await a.click('dialog .writingActions summary')
  await a.button('Discard draft')
  await a.button('Discard')
  await a.wait('document.querySelector("dialog [name=reply]")?.value===""')
  await a.closeModal()
  assert.equal(await a.js('document.querySelectorAll(".writingButton").length'), 0)
  await a.clean()
})

test('a removed discussion leaves an unpublished reply readable without a send action', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Writer')
  await b.enroll('Reader')
  await connect(a, b)
  await a.button('New post')
  await a.fill('text', 'Walking together')
  await a.button('Post publicly')
  await a.has('Walking together', 'main article')
  await transfer(a, b)
  await b.button('Open 0 replies')
  const text = 'I can bring a map. '.repeat(50) + 'And a torch.'
  await b.fill('reply', text)
  await b.click('dialog .writingActions summary')
  await b.button('Save draft')
  await b.wait('!document.querySelector("dialog[open]")')
  await a.button('Post options')
  await a.button('Hide this in the app')
  await a.wait('!document.querySelector("dialog[open]")')
  await transfer(a, b)
  await drafts(b)
  await b.has('Discussion unavailable', 'dialog')
  await b.has('Copy text', 'dialog')
  assert.equal(await b.js('document.querySelector(".draftChoice p").textContent'), text)
  assert.equal(
    await b.js('document.querySelector("dialog").innerText.includes("Continue reply")'),
    false,
  )
  await a.clean()
  await b.clean()
})

test('private edits on two devices stay out of public updates and require a choice before publication', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site),
    c = await tab(site)
  await a.enroll('Erin')
  await c.enroll('Taylor')
  await connect(a, c)
  await a.button('New post')
  await a.fill('text', 'A late lunch')
  await stored(a)
  await a.closeModal()
  for (const p of [a, c]) {
    await p.button('Account and settings')
    await p.button('Exchange updates')
  }
  await c.accept(await a.packet())
  await c.has('Already up to date', 'dialog')
  await a.closeModal()
  await c.closeModal()
  assert.equal(
    await c.js('document.querySelectorAll(".writingButton, article[data-post]").length'),
    0,
  )
  await pair(a, b)
  for (const [page, text] of [
    [a, 'Book two seats'],
    [b, 'Book three seats'],
  ]) {
    await drafts(page)
    await page.button('Continue post')
    assert.equal(await value(page, 'text'), 'A late lunch')
    await page.fill('text', text)
    await page.click('dialog .writingActions summary')
    await page.button('Save draft')
    await page.closeModal()
  }
  const file = await privateSync(b, a)
  assert.ok(!file.includes('Book three seats'))
  await drafts(a)
  await a.button('Review drafts')
  await a.has('Book two seats', 'dialog')
  await a.has('Book three seats', 'dialog')
  await a.snap('writing-review')
  await a.js(
    '[...document.querySelectorAll(".draftChoice")].find(el=>el.innerText.includes("Book three")).querySelector("button").click()',
  )
  await a.button('Continue post')
  assert.equal(await value(a, 'text'), 'Book three seats')
  await a.button('Post publicly')
  await a.has('Book three seats', 'main article')
  await privateSync(a, b)
  await b.has('Book three seats', 'main article')
  assert.equal(await b.js('document.querySelectorAll(".writingButton").length'), 0)
  await transfer(a, c)
  await c.has('Book three seats', 'main article')
  assert.equal(await c.js('document.body.innerText.includes("Book two seats")'), false)
  for (const page of [a, b, c]) await page.clean()
})
