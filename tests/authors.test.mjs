// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, phrase } from './flows.mjs'
import { identity } from '../docs/protocol/events.js'
import { Network } from '../docs/protocol/network.js'
import { publishAuthor, readAuthor } from '../docs/protocol/author.js'

const edition = async (name) => {
  const net = new Network()
  const me = await identity()
  async function add(body) {
    return net.ingest(await net.make(me, body))
  }
  await add({ type: 'profile', name, bio: 'Read at your own pace', box: me.box })
  return async (text) => {
    const event = await add({ type: 'post', text, topic: 'Outdoors', place: 'West Beach' })
    return publishAuthor(net, me, [event.id])
  }
}

test('a writer shares just one post and a reader opens the link before signing up', async (t) => {
  const site = await fixture(t)
  const w = await tab(site),
    r = await tab(site, { width: 360, height: 780 })
  await w.enroll('Amara')
  for (const text of ['Leave this out', 'A garden in bloom']) {
    await w.button('New post')
    await w.fill('text', text)
    await w.button('Post')
    await w.has(text, 'main')
  }
  await w.button('Profile')
  await w.button('Share my posts')
  await w.click('dialog [name=selection]')
  await w.has('1 post selected', 'dialog')
  await w.button('Prepare writer page')
  await w.has('Your writer page is ready', 'dialog')
  const link = await w.js('document.querySelector("[name=writerLink]").value')
  assert.ok(link.startsWith(site.url + '/#author=llap:author:1:'))
  const page = await readAuthor(new URL(link).hash.slice(8))
  assert.deepEqual(
    page.posts.map((e) => e.body.text),
    ['A garden in bloom'],
  )
  assert.ok(await w.js('!!document.querySelector("dialog canvas")'))
  await w.snap('writer-share')
  await r.wait('!!document.querySelector(".entry:not([hidden])")')
  await r.js('location.hash=' + JSON.stringify(new URL(link).hash))
  await r.has('A garden in bloom', 'dialog[open]')
  assert.equal(await r.js('location.hash'), '')
  assert.ok(!(await r.js('document.body.innerText.includes("Leave this out")')))
  await r.snap('writer-new')
  await r.button('Continue to follow')
  await r.fill('name', 'Noel')
  await r.fill('password', phrase)
  await r.click('[name=consent]')
  await r.button('Create my network')
  await r.button('Later in Settings')
  await r.has('Outside your network', 'dialog')
  await r.button('Add to Following')
  await r.has('A garden in bloom', 'main')
  await r.has('Reading only', 'main')
  assert.equal(await r.js('document.querySelectorAll("main .postActions button").length'), 1)
  await r.snap('writer-mobile')
  await r.button('Bookmark')
  await r.wait('!!document.querySelector("[aria-label=\\"Remove bookmark\\"]")')
  await r.button('View Amara')
  await r.has('You have no path', 'dialog')
  assert.ok(!(await r.js('document.querySelector("dialog").innerText.includes("Message")')))
  await r.closeModal()
  await r.click('.tabs button:first-child')
  await r.has('This is the start of your feed')
  assert.ok(!(await r.js('document.querySelector("main").innerText.includes("A garden in bloom")')))
  await r.button('Saved')
  await r.has('A garden in bloom', 'main')
  await r.go('/')
  await r.fill('password', phrase)
  await r.button('Unlock')
  await r.ready()
  await r.button('Following')
  await r.has('A garden in bloom', 'main')
  await r.click('.post .byline .secondary')
  await r.has('Who would you like to read?', 'main')
  await r.button('Open a writer page')
  await r.fill('writer', link)
  await r.button('Preview page')
  await r.button('Add to Following')
  await r.has('A garden in bloom', 'main')
  await r.clean()
})

test('an external edition requires consent and is pinned to one writer even if the host changes', async (t) => {
  const site = await fixture(t)
  const r = await tab(site)
  await r.enroll('Robin')
  const writer = await edition('Sol')
  const other = await edition('Sol')
  const file = 'https://publisher.example/notes.json'
  const setPage = (page) => r.js('window.currentEdition=' + JSON.stringify(page))
  await r.js(
    'window.req=[];const originalFetch=window.fetch;window.fetch=(url,opt)=>{if(String(url)!==' +
      JSON.stringify(file) +
      ')return originalFetch(url,opt);req.push([String(url),opt.credentials,opt.redirect,opt.referrerPolicy]);return Promise.resolve(new Response(JSON.stringify(window.currentEdition)))}',
  )
  const first = await writer('First edition')
  await setPage(first)
  await r.button('Following')
  await r.button('Open a writer page')
  await r.fill('writer', file)
  await r.button('Preview page')
  await r.has(file, 'dialog')
  assert.deepEqual(await r.js('window.req'), [])
  await r.button('Check for posts')
  await r.has('First edition', 'dialog')
  await r.button('Add to Following')
  await r.has('First edition', 'main')
  assert.deepEqual(await r.js('window.req'), [[file, 'omit', 'error', 'no-referrer']])
  await r.button('Check for updates')
  await setPage(await writer('Second edition'))
  await r.button('Check selected pages')
  await r.has('New edition saved', 'dialog')
  await r.has('Second edition', 'main')
  assert.ok(!(await r.js('document.querySelector("main").innerText.includes("First edition")')))
  await setPage(first)
  await r.button('Check selected pages')
  await r.has('already have a newer', 'dialog')
  await setPage(await other('Other person'))
  await r.button('Check selected pages')
  await r.has('different writer', 'dialog')
  await r.button('Return to Following')
  await r.has('Second edition', 'main')
  await r.button('View Sol')
  await r.button('Forget address')
  await r.wait('!document.querySelector("dialog").innerText.includes("Forget address")')
  await r.closeModal()
  assert.equal(await r.js('window.req.length'), 4)
  assert.ok(!(await r.js('document.querySelector("main").innerText.includes("Check for updates")')))
  await r.clean()
})
