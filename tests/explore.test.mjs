// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, connect } from './flows.mjs'

async function demo(t) {
  const site = await fixture(t),
    a = await tab(site)
  await a.go('/mock/')
  await a.ready()
  return a
}
async function select(a, selector, value) {
  await a.js(
    '(()=>{const el=document.querySelector(' +
      JSON.stringify(selector) +
      ');el.value=' +
      JSON.stringify(value) +
      ';el.dispatchEvent(new Event("change"))})()',
  )
}
async function fits(a) {
  assert.ok(
    await a.js(
      '(()=>{const el=document.querySelector("dialog[open]")||document.documentElement;return el.scrollWidth<=el.clientWidth})()',
    ),
  )
}
const marked = (a, position) =>
  a.wait('document.querySelector(".proposition .stance.' + position + '")?.ariaPressed==="true"')

test('a reader can examine the strongest objections and revise their own public stance', async (t) => {
  const a = await demo(t)
  await a.button('Explore')
  await a.has('Start a claim')
  await a.snap('explore')
  await a.fill('explore', 'Friday')
  await a.has('upstairs reading room')
  await a.button('Explore arguments')
  await a.has('Stronger version', 'dialog')
  await a.snap('debate')
  await a.button('Agree')
  await marked(a, 'agree')
  await a.button('Unsure')
  await marked(a, 'unsure')
  await a.button('Withdraw response')
  await a.wait('!document.querySelector(".proposition .stance[aria-pressed=true]")')
  await a.click('.proposition .breakdown summary')
  await a.has('Raw responses', 'dialog')
  await a.has('Direct link', 'dialog')
  await a.click('.proposition .breakdown summary')
  await a.button('Collapse point')
  await a.wait('!document.querySelector("dialog").innerText.includes("Stronger version")')
  await a.button('Expand point')
  await a.has('Stronger version', 'dialog')
  await a.button('Add a point')
  await select(a, 'select[name=relation]', 'challenge')
  await a.fill('statement', 'Is the reading room schedule different in summer?')
  await a.fill('source', 'The June timetable.')
  await a.button('Publish point')
  await a.has('The June timetable.', 'dialog')
  await a.button('Withdraw point')
  await a.button('Confirm withdrawal')
  await a.has('Withdrawn by the author', 'dialog')
  for (const size of [390, 320]) {
    await a.size(size, 844)
    await fits(a)
    if (size === 390) {
      await a.js('document.querySelector("dialog").scrollTop=0')
      await a.snap('debate-mobile')
    }
  }
  await a.closeModal()
  await fits(a)
  await a.button('Start a claim')
  await a.fill('statement', 'The study group meets on Thursday.')
  await a.button('Publish claim')
  await a.has('This is your statement.', 'dialog')
  await a.has('The study group', 'dialog')
  await a.clean()
})

test('translations keep the original, requests, criteria, acknowledgments and competing versions separate', async (t) => {
  const a = await demo(t)
  await a.button('Read in Spanish')
  await a.has('Me levanté', 'dialog')
  await a.has('Woke up at 4', 'dialog')
  await a.has('Madrugué', 'dialog')
  await a.snap('translations')
  await a.button('Request translation')
  await a.has('4 requested', 'dialog')
  await a.button('Cancel request')
  await a.has('3 requested', 'dialog')
  await a.button('Helpful')
  await a.has('Thanked', 'dialog')
  await a.button('Thanked')
  await a.wait('!document.querySelector(".version button[aria-pressed=true]")')
  await a.button('Suggest a criterion')
  await a.fill('criterion', 'Keeps the sense of having the place to ourselves')
  await a.button('Add criterion')
  await a.has('Keeps the sense', 'dialog')
  await a.click('.version .axis .stance.agree')
  await a.wait('document.querySelector(".version .axis .stance.agree")?.ariaPressed==="true"')
  await a.button('Discuss criterion')
  await a.has('Review criterion')
  await a.button('Back')
  await a.button('Choose translation language')
  await a.fill('language', 'es-MX')
  await a.button('Use language')
  await a.has('No version in', 'dialog')
  await a.button('Offer translation')
  await a.fill('text', 'Me levanté muy temprano…')
  await a.fill('note', 'Especially for readers in Mexico.')
  await a.button('Publish translation')
  await a.has('Especially for readers in Mexico.', 'dialog')
  await a.button('Withdraw translation')
  await a.button('Withdraw this version')
  await a.has('No version in', 'dialog')
  await a.closeModal()
  await a.button('Explore')
  await a.button('Translations')
  await a.has('Requested by readers')
  await a.fill('explore', 'French')
  await a.has('repair café')
  await a.button('Open request')
  await a.has('2 requested', 'dialog')
  await a.size(320, 780)
  await fits(a)
  await a.closeModal()
  await fits(a)
  await a.clean()
})

async function exchange(from, to) {
  await from.button('Account and settings')
  await from.button('Exchange updates')
  const packet = await from.packet()
  await from.closeModal()
  await to.button('Account and settings')
  await to.button('Exchange updates')
  await to.accept(packet)
  await to.has('Added', 'dialog')
  await to.closeModal()
}
test('a claim travels with the original post and the other person can translate and assess it', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Alice')
  await b.enroll('Ben')
  await connect(a, b)
  await a.button('New post')
  await a.fill('text', 'Hours for the community garden.')
  await a.button('Post')
  await a.button('Hours for the community garden.')
  await a.button('Check a claim')
  await a.button('Start a claim')
  await a.fill('statement', 'The garden opens at noon.')
  await a.button('Publish claim')
  await a.has('The garden opens at noon.', 'dialog')
  await a.button('Translate')
  await a.button('Choose translation language')
  await a.fill('language', 'es')
  await a.button('Use language')
  await a.button('Request translation')
  await a.has('1 requested', 'dialog')
  await a.closeModal()
  await exchange(a, b)
  await b.button('Explore')
  await b.button('Explore arguments')
  await b.button('Agree')
  await marked(b, 'agree')
  await b.button('Translate')
  await b.has('1 requested', 'dialog')
  await b.button('Offer translation')
  await b.fill('text', 'El jardín abre al mediodía.')
  await b.button('Publish translation')
  await b.has('El jardín', 'dialog')
  await b.closeModal()
  await exchange(b, a)
  await a.button('Explore')
  await a.has('100% agreement')
  await a.has('one direct link')
  await a.button('Translations')
  await a.button('Open request')
  await a.has('El jardín', 'dialog')
  await a.clean()
  await b.clean()
})
