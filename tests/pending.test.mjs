// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, connect, introduce, transfer } from './flows.mjs'

const visible = (page, text, scope = 'dialog') =>
  page.js(
    'document.querySelector(' +
      JSON.stringify(scope) +
      ').innerText.includes(' +
      JSON.stringify(text) +
      ')',
  )

test('unfinished first meetings survive closing the sheet and a withdrawal defeats late delivery', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Avery')
  await b.enroll('Blair')
  await b.size(360, 800)
  await introduce(a, b)
  await a.match()
  await b.match()
  await b.accept(await a.packet())
  await b.has('Waiting for Avery', 'dialog')
  // Closing the sheet drops Avery’s approval, so the words come first again.
  await a.closeModal()
  await a.button('Link up')
  await a.accept(await b.packet())
  await a.has('Your turn to confirm', 'dialog')
  assert.equal(await a.js('!!document.querySelector("dialog [name=mine]")'), false)
  await a.closeModal()
  await b.closeModal()

  await a.button('Link up')
  await a.button('1 unfinished meeting')
  await a.has('First link · Your turn', 'dialog')
  await a.button('Review')
  await a.has('Your turn to confirm', 'dialog')
  assert.equal(await visible(a, 'Withdraw my confirmation'), false)
  await a.match()
  await a.has('Check both screens', 'dialog h2')
  await a.closeModal()
  await b.button('My network')
  await b.button('1 unfinished meeting')
  await b.has('First link · You confirmed', 'dialog')
  await b.snap('pending-mobile')
  await b.button('Review')
  await b.has('Waiting for Avery', 'dialog')
  await b.button('Withdraw my confirmation')
  await b.button('Keep waiting')
  await b.has('Waiting for Avery', 'dialog')
  await b.button('Withdraw my confirmation')
  await b.button('Withdraw confirmation')
  await b.has('Confirmation withdrawn', 'dialog')
  await b.button('Share updated history')
  await b.has('Exchange updates', 'dialog')
  await b.closeModal()

  // A still believes they are linked. B must reject A's old confirmation.
  await transfer(a, b)
  await b.has('No links yet', 'main')
  assert.equal(await visible(b, 'unfinished meeting', 'main'), false)
  await transfer(b, a)
  await a.button('My network')
  await a.has('No links yet', 'main')
  await connect(a, b)
  await b.button('Messages')
  await b.button('Message')
  await b.has('Avery', 'dialog')
  await b.closeModal()
  await a.clean()
  await b.clean()
})

test('a first confirmation left unanswered for ten minutes expires and a late answer cannot complete it', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site)
  // Both start eleven minutes ago, so no record is ever dated ahead of a reader.
  const early = 'globalThis.realNow = Date.now; Date.now = () => globalThis.realNow() - 660000'
  const present = 'Date.now = globalThis.realNow'
  await a.js(early)
  await b.js(early)
  await a.enroll('Avery')
  await b.enroll('Blair')
  await introduce(a, b)
  await a.match()
  await b.match()
  await b.accept(await a.packet())
  await b.has('Finish before', 'dialog')
  const first = await b.packet()
  // Blair’s ten minutes pass with no answer. Avery then confirms from the
  // earlier code with a signed time that still looks close enough.
  await b.js(present)
  await a.accept(first)
  await a.has('Check both screens', 'dialog h2')
  await b.accept(await a.packet())
  await b.has('expired before Avery answered', 'dialog')
  await b.has('Start again together', 'dialog h2')
  assert.equal(await visible(b, 'You’re linked!'), false)
  await b.closeModal()
  await a.closeModal()
  await b.button('My network')
  await b.has('No links yet', 'main')
  assert.equal(await visible(b, 'unfinished meeting', 'main'), false)
  // Avery took the pair for a link until Blair’s reset arrived.
  await a.js(present)
  await transfer(b, a)
  await a.button('My network')
  await a.has('No links yet', 'main')
  // Starting again works as usual.
  await connect(a, b)
  await b.button('My network')
  assert.equal(await visible(b, 'No links yet', 'main'), false)
  await a.clean()
  await b.clean()
})

test('reopening a check-in on a direct link never offers the first-meeting reset', async (t) => {
  const a = await tab(await fixture(t))
  await a.go('/mock/')
  await a.ready()
  await a.click('.orbit button[aria-label^="Maya"]')
  await a.button('Check in again')
  await a.has('Your existing link stays active', 'dialog')
  await a.button('We’re together · Confirm')
  await a.has('Waiting for Maya', 'dialog')
  await a.closeModal()
  await a.button('My network')
  await a.button('1 unfinished meeting')
  await a.has('Check-in · You confirmed', 'dialog')
  await a.button('Review')
  await a.has('Your existing link stays active', 'dialog')
  assert.equal(await visible(a, 'Withdraw my confirmation'), false)
  await a.button('Simulate their confirmation')
  await a.has('You’re linked!', 'dialog')
  await a.closeModal()
  assert.equal(await visible(a, 'unfinished meeting', 'main'), false)
  await a.clean()
})

test('meeting expiry clears both the prompt and the previous word checklist', async (t) => {
  const a = await tab(await fixture(t))
  await a.go('/mock/')
  await a.ready()
  await a.button('Link up')
  await a.button('Try a sample link')
  await a.wait('document.querySelectorAll("dialog .wordList button").length===8')
  await a.click('dialog .wordList button')
  await a.js(
    'globalThis.schedule = window.setTimeout; window.setTimeout = (callback,ms,...args)=> schedule(callback,ms>590000 ? 300:ms,...args)',
  )
  await a.button('We’re together · Confirm')
  await a.has('Waiting for Robin', 'dialog')
  await a.js('const then=Date.now(); Date.now=()=>then+600001')
  await a.has('The ten minutes are up', 'dialog')
  await a.wait('document.querySelectorAll("dialog .wordList button").length===8')
  assert.equal(await a.js('!!document.querySelector(".wordList [aria-pressed=true]")'), false)
  assert.equal(await visible(a, 'Withdraw my confirmation'), false)
  await a.closeModal()
  await a.button('My network')
  assert.equal(await visible(a, 'unfinished meeting', 'main'), false)
  await a.clean()
})

test('crossing offline confirmations and a previous check-in never hide the final handoff', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  const b = await tab(site)
  await a.size(320, 740)
  await a.enroll('Avery')
  await b.enroll('Blair' + 'W'.repeat(43))
  const fits = () =>
    a.js(
      'document.querySelector("dialog").scrollWidth <= document.querySelector("dialog").clientWidth + 1',
    )
  const swap = async () => {
    const x = await a.packet()
    const y = await b.packet()
    await a.accept(y)
    await b.accept(x)
  }
  for (const repeat of [false, true]) {
    await introduce(a, b)
    for (const p of [a, b]) {
      assert.equal(await visible(p, 'Your existing link stays active'), repeat)
      if (p === a) assert.ok(await fits(), 'The words fit beside a long name')
      await p.match()
      await p.has('Take turns scanning', 'dialog h2')
      if (p === a) assert.ok(await fits(), 'The next step fits a long name')
    }
    // Someone who already has the other profile signs right away. A first
    // meeting takes one swap for the profiles before either can sign.
    if (!repeat) {
      await swap()
      for (const p of [a, b]) await p.has('Finish before', 'dialog')
    }
    // Both people captured the other phone's first confirmation, so
    // neither update showed the new pair together.
    await swap()
    for (const p of [a, b]) {
      await p.has('Check both screens', 'dialog h2')
      assert.equal(await p.js('document.querySelectorAll("dialog .done").length'), 0)
      if (p === a) assert.ok(await fits(), 'Save file button fits the full name')
      await p.button('Both screens are ready')
      await p.has('You’re linked!', 'dialog h2')
      if (p === a) assert.ok(await fits(), 'Name and message button fit the screen')
      await p.closeModal()
    }
  }
  await a.clean()
  await b.clean()
})

test('two unmatched confirmations caused by clock skew explain why the pair is still waiting', async (t) => {
  const site = await fixture(t),
    a = await tab(site),
    b = await tab(site)
  await a.enroll('Avery')
  await b.enroll('Blair')
  await transfer(a, b)
  await transfer(b, a)
  await introduce(a, b)
  await a.js('globalThis.realNow = Date.now; Date.now=()=>realNow()-555000')
  await b.js('globalThis.realNow = Date.now; Date.now=()=>realNow()+80000')
  for (const p of [a, b]) {
    await p.match()
    await p.has('Finish before', 'dialog')
  }
  await a.js('Date.now=realNow')
  await b.js('Date.now=realNow')
  await a.accept(await b.packet())
  await a.has('Check both clocks', 'dialog')
  assert.equal(await visible(a, 'You’re linked!'), false)
  await a.clean()
  await b.clean()
})
