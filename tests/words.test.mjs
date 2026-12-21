// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab } from './flows.mjs'
import { serve } from '../server.mjs'

async function read(page) {
  await page.wait('document.querySelectorAll("dialog .wordList b").length===8')
  return page.js('[...document.querySelectorAll("dialog .wordList b")].map(e=>e.textContent)')
}
const lang = async (page, name) => {
  await page.js(
    '(()=>{const sel=document.querySelector("dialog .comparison select");sel.value=' +
      JSON.stringify(name) +
      ';sel.dispatchEvent(new Event("change"))})()',
  )
}
const code = (page) => page.js('document.querySelector("dialog .wordAlternate code").textContent')
test('both screens can compare words before either signs, keep their place and switch languages', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Jean')
  await b.enroll('Taylor')
  await a.button('Link up')
  await b.button('Link up')
  const first = await a.packet(),
    second = await b.packet()
  await a.accept(second)
  await b.accept(first)
  const initial = await read(a)
  assert.deepEqual(initial, await read(b))
  assert.equal(await code(a), await code(b))
  assert.match(await code(a), /^(?:[0-9A-F]{4} ){4}[0-9A-F]{4}$/)
  await a.js('document.querySelector(".wordList button").click()')
  assert.equal(await a.js('document.querySelector(".wordList button").ariaPressed'), 'true')
  await a.size(390, 844)
  await a.snap('words-mobile')
  const positions = (page) =>
    page.js(
      '[...document.querySelectorAll(".wordList button")].map(b=>{const {x,y}=b.getBoundingClientRect();return {x,y}})',
    )
  for (const screen of [a, b]) {
    const layout = await positions(screen)
    for (let i = 0; i < 4; i++) {
      assert.equal(layout[i].x, layout[0].x)
      assert.ok(layout[i].x < layout[i + 4].x)
      assert.equal(layout[i].y, layout[i + 4].y)
      if (i) assert.ok(layout[i].y > layout[i - 1].y)
    }
  }
  await a.size(300, 844)
  const narrow = await positions(a)
  assert.ok(narrow.every(({ x, y }, i) => x === narrow[0].x && (!i || y > narrow[i - 1].y)))
  await a.size(390, 844)
  for (const name of ['spanish', 'french', 'korean', 'chinese_traditional', 'japanese']) {
    await lang(a, name)
    await lang(b, name)
    const words = await read(a)
    assert.deepEqual(words, await read(b))
    assert.notDeepEqual(words, initial)
    assert.equal(await a.js('document.querySelector(".wordList button").ariaPressed'), 'false')
    assert.ok(
      await a.js(
        'document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth',
      ),
    )
  }
  await a.js('document.querySelector(".wordList button").click()')
  await a.button('We’re together · Confirm')
  await a.has('Waiting for Taylor')
  assert.deepEqual(await read(a), await read(b))
  assert.equal(await a.js('document.querySelector(".wordList button").ariaPressed'), 'true')
  await b.accept(await a.packet())
  await b.has('Your turn to confirm')
  assert.deepEqual(await read(a), await read(b))
  await b.button('We’re together · Confirm')
  await b.has('Check both screens', 'dialog h2')
  await a.accept(await b.packet())
  await a.has('You’re linked!', 'dialog h2')
  await b.button('Both screens are ready')
  await b.has('You’re linked!', 'dialog h2')
  await a.clean()
  await b.clean()
})
test('a relay profile lookup accepts eight words, with a distinct shared comparison', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.go('/mock/')
  await a.ready()
  await a.button('My network')
  // Choose a first meeting. Direct links open the check-in flow instead.
  await a.button('Discover')
  await a.button('Open profile')
  await a.js('document.querySelector(".profileCode").open=true')
  const words = await read(a)
  const name = await a.js('document.querySelector("dialog h2").textContent')
  await a.closeModal()
  await a.button('Link up')
  await a.js('document.querySelector(".myCodeLookup").open=true')
  await a.fill('code', words.join('   ').toUpperCase())
  await a.button('Check')
  await a.has('Is this who you met?', 'dialog')
  await a.has(name, 'dialog')
  assert.notDeepEqual(await read(a), words)
  await a.clean()
})
test('an unavailable dictionary reveals a usable comparison code', async (t) => {
  const site = await fixture(t, (req, res) => {
    if (req.url.startsWith('/words/')) {
      res.writeHead(404)
      res.end()
      return
    }
    return serve(req, res)
  })
  const a = await tab(site)
  await a.go('/mock/')
  await a.ready()
  await a.button('Link up')
  await a.button('Try a sample link')
  await a.has('Words are unavailable')
  assert.ok(await a.js('document.querySelector(".wordAlternate").open'))
  assert.equal((await code(a)).length, 24)
  await a.button('We’re together · Confirm')
  await a.has('Waiting for')
})
