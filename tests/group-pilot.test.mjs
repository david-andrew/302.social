// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { serve } from '../server.mjs'
import { fixture } from './browser.mjs'
import { tab, connectRelay, phrase } from './flows.mjs'

const relaySource = new URL('../../llap/protocol/relay.js', import.meta.url)
const options = { skip: !existsSync(relaySource) }
const viewport = { width: 375, height: 812 }
async function groupSite(t) {
  const { relay } = await import(relaySource)
  const r = await relay(':memory:')
  t.after(() => r.close())
  const site = await fixture(t, (req, res) =>
    req.url.startsWith('/v1/') ? r.handle(req, res) : serve(req, res),
  )
  async function join(name) {
    const p = await tab(site, viewport)
    await p.enroll(name, site.url)
    return p
  }
  async function reopen(previous) {
    const p = await tab(site, { ...viewport, context: previous.context })
    await p.fill('password', phrase)
    await p.button('Unlock')
    await p.ready()
    return p
  }
  return { site, join, reopen, r }
}
async function startChat(p) {
  await p.button('Messages')
  await p.button('New group')
  await p.fill('group', 'Off by one')
  await p.click('.pickPerson:nth-child(1) input')
  await p.click('.pickPerson:nth-child(2) input')
  await p.button('Start conversation')
  await p.has('Off by one', 'dialog')
}
async function send(p, text) {
  await p.fill('text', text)
  await p.button('Send message')
  await p.has(text, '.bubbles')
}
async function sharePhoto(p) {
  await p.button('Photo')
  await p.has('Choose a photo', 'dialog')
  const { root } = await p.send('DOM.getDocument')
  const { nodeId } = await p.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: 'dialog[open] input[type=file]',
  })
  await p.send('DOM.setFileInputFiles', {
    nodeId,
    files: [fileURLToPath(new URL('./fixtures/photos/scene6.jpg', import.meta.url))],
  })
  await p.wait('document.querySelector(".messageMedia img")?.naturalWidth > 0')
  await p.fill('alt', 'The view after closing all my tabs')
  await p.fill('caption', 'Task complete.')
  await p.button('Send photo')
  await p.has('Task complete.', '.bubbles')
}
async function openChat(p) {
  await p.button('Messages')
  await p.has('Off by one', '.threadList')
  await p.click('.openChat:has(.groupFace)')
  await p.has('Off by one', 'dialog')
}

test(
  'a new relay link opens the right conversation or a group with the new friend selected',
  options,
  async (t) => {
    const { join, r } = await groupSite(t)
    const a = await join('Ari'),
      b = await join('Bella'),
      c = await join('Clio')
    await connectRelay(a, b, r, { stay: true })
    await a.has('Your shared relay keeps messages', 'dialog')
    assert.ok(
      !(await a.js('document.querySelector("dialog").innerText.includes("Start a group chat")')),
    )
    await a.button('Message Bella')
    await b.button('Message Ari')
    await send(a, 'Checking in while we are here.')
    await b.has('Checking in while we are here.', '.bubbles')
    await a.closeModal()
    await b.closeModal()
    await connectRelay(a, c, r, { stay: true })
    await a.snap('relay-linked')
    await a.button('Start a group chat')
    await a.has('Clio', '.selectedPeople')
    assert.equal(await a.js('document.querySelectorAll(".selectedPeople button").length'), 1)
    await a.click('.pickPerson input:not(:checked)')
    await a.fill('group', 'Our weekly links')
    await a.button('Start conversation')
    await send(a, 'Welcome! Any news?')
    await c.button('Done')
    await c.button('Open conversation')
    await c.has('Welcome! Any news?', '.bubbles')
    assert.ok(
      !(await c.js('document.querySelector("dialog").innerText.includes("Checking in while")')),
    )
    for (const p of [a, b, c]) await p.clean()
  },
)
test(
  'a linked trio can exchange news, a picture and replies with no overlap, then lose a path',
  options,
  async (t) => {
    const { join, reopen, r } = await groupSite(t)
    let a = await join('Alex'),
      b = await join('Blair'),
      c = await join('Cleo')
    await connectRelay(a, b, r)
    await b.close()
    await c.button('Messages')
    await c.has('No conversations yet')
    await connectRelay(a, c, r)
    await c.close()
    await startChat(a)
    const news = 'Worth a look (https://example.org/article?v=1#update).'
    await send(a, news)
    await sharePhoto(a)
    await a.snap('trio-sender')
    const history = JSON.stringify([...r.net.events.values()])
    for (const value of [
      'Off by one',
      'Worth a look',
      'Task complete.',
      'example.org',
      'after closing',
    ])
      assert.ok(!history.includes(value))
    await a.clean()
    await a.close()
    b = await reopen(b)
    await b.has('2 unread messages', 'main')
    await b.wait('document.querySelector("nav [data-unread]")?.dataset.unread==="2"')
    await b.snap('trio-welcome')
    await b.button('Open conversation')
    await b.has(news, '.bubbles')
    assert.deepEqual(
      await b.js(
        '(()=>{const a=document.querySelector(".bubbles a.webLink");return [a.href,a.target,a.rel,a.referrerPolicy]})()',
      ),
      [
        'https://example.org/article?v=1#update',
        '_blank',
        'noopener noreferrer nofollow',
        'no-referrer',
      ],
    )
    await b.wait('!document.querySelector("nav [data-unread]")')
    assert.equal(
      await b.js(
        'performance.getEntriesByType("resource").some(r=>r.name.includes("example.org"))',
      ),
      false,
    )
    await b.button('Show photo')
    await b.wait('document.querySelector(".bubbles img")?.naturalWidth>0')
    await b.snap('trio-reader')
    await b.button('Reply')
    await send(b, 'They shipped it yesterday.')
    await b.clean()
    await b.close()
    c = await reopen(c)
    await openChat(c)
    await c.has('They shipped it yesterday.', '.bubbles')
    await c.has('In reply to Alex', '.bubbles')
    await send(c, 'Can we try it on Friday?')
    await c.clean()
    a = await reopen(a)
    await openChat(a)
    await a.has('Can we try it on Friday?', '.bubbles')
    await a.button('Find in chat')
    await a.button('Photos')
    await a.fill('chatSearch', 'closing all my tabs')
    await a.has('Task complete.', '.foundList')
    assert.ok(await a.js('!document.querySelector(".foundList img")'))
    await c.closeModal()
    await c.button('My network')
    await c.button('Open profile')
    await c.button('Unlink or block')
    await c.button('Remove direct link')
    await a.has('Messages are unavailable.', 'dialog')
    assert.ok(await a.js('!document.querySelector(".foundList,[name=chatSearch]")'))
    await a.button('Back')
    await a.has('Messages are unavailable.', 'dialog')
    assert.ok(!(await a.js('document.body.innerText.includes("Worth a look")')))
    await a.clean()
    b = await reopen(b)
    assert.equal(await b.js('document.querySelector("nav [data-unread]")'), null)
    await b.button('Messages')
    await b.has('Alex', 'main')
    assert.equal(await b.js('document.querySelectorAll(".openChat").length'), 0)
    await b.clean()
  },
)

test(
  'opening a long conversation preserves unseen lines, even a late arrival with an earlier time',
  options,
  async (t) => {
    const { join, reopen, r } = await groupSite(t)
    const a = await join('Robin')
    let b = await join('Avery')
    await connectRelay(a, b, r)
    await b.close()
    await a.button('Messages')
    await a.button('Message')
    for (let i = 0; i < 7; i++) {
      await send(
        a,
        'Update ' + i + '. ' + 'A long discussion about the news this morning. '.repeat(5).trim(),
      )
    }
    b = await reopen(b)
    await b.has('7 unread messages', 'main')
    await b.button('Open conversation')
    await b.has('Update 6.', '.bubbles')
    await b.wait('Number(document.querySelector("nav [data-unread]")?.dataset.unread)<7')
    assert.ok(await b.js('Number(document.querySelector("nav [data-unread]")?.dataset.unread)>=4'))
    await b.snap('trio-unread')
    await b.closeModal()
    const before = await b.js('Number(document.querySelector("nav [data-unread]").dataset.unread)')
    await b.button('Open conversation')
    const offset =
      '(()=>{const box=document.querySelector(".bubbles"); return Math.abs(box.getBoundingClientRect().top - box.querySelector(".unreadBoundary").getBoundingClientRect().top)})()'
    await b.wait(offset + '<3')
    // Pause to read before the next jump. A fleeting glimpse deliberately
    // leaves a line unread, including when a new message arrives mid-scroll.
    await b.wait('Number(document.querySelector("nav [data-unread]")?.dataset.unread)<' + before)
    await send(a, 'One more note while you read.')
    await b.has('One more note while you read.', '.bubbles')
    await b.wait(offset + '<3')
    for (let i = 0; i < 10 && (await b.js('!!document.querySelector("nav [data-unread]")')); i++) {
      const count = await b.js(
        'Number(document.querySelector("nav [data-unread]")?.dataset.unread)',
      )
      if (!count) break
      await b.js(
        '(()=>{const box=document.querySelector(".bubbles");box.scrollTop+=box.clientHeight*0.85})()',
      )
      await b.wait(
        'Number(document.querySelector("nav [data-unread]")?.dataset.unread??0)<' + count,
      )
    }
    await b.wait('!document.querySelector("nav [data-unread]")')
    await send(b, 'Good idea.')
    await b.closeModal()
    // A reader with a faster clock types before the news writer's last line.
    await b.js('(()=>{const now=Date.now;Date.now=()=>now()+30000})()')
    await b.button('Messages')
    await b.click('.openChat')
    await send(b, 'I will ask around.')
    await b.closeModal()
    await send(a, 'Sent with the earlier timestamp.')
    await b.wait('document.querySelector("nav [data-unread]")?.dataset.unread==="1"')
    await b.click('.openChat')
    await b.has('Sent with the earlier timestamp.', '.bubbles')
    await b.wait('!document.querySelector("nav [data-unread]")')
    await a.clean()
    await b.clean()
  },
)

test(
  'a fourth person connects through a friend and receives only the enlarged conversation',
  options,
  async (t) => {
    const { join, r } = await groupSite(t)
    const a = await join('Alex'),
      b = await join('Blair'),
      c = await join('Cleo')
    await connectRelay(a, b, r)
    await connectRelay(a, c, r)
    await a.has('Start a group chat', 'main')
    await startChat(a)
    await send(a, 'Three of us here today.')
    await a.fill('text', 'A private draft for later')
    await a.has('Draft saved', 'dialog')
    const d = await join('Devon')
    await d.button('Messages')
    await d.has('No conversations yet', 'main')
    await connectRelay(b, d, r)
    await d.has('Alex', 'main')
    assert.equal(await d.js('document.querySelectorAll(".openChat").length'), 0)
    await a.click('.chatMembers summary')
    await a.button('Add people')
    await a.has('Devon', 'dialog')
    await a.has('Your earlier chat stays separate', 'dialog')
    assert.equal(await a.js('document.querySelector("dialog [name=group]").value'), 'Off by one')
    assert.equal(await a.js('document.querySelectorAll("dialog .pickPerson").length'), 1)
    assert.equal(await a.js('document.querySelector("dialog [type=submit]").disabled'), true)
    await a.click('.pickPerson input')
    await a.snap('group-expansion')
    await a.button('Continue with this group')
    await a.has('4 people', 'dialog')
    assert.equal(await a.js('document.querySelector("dialog [name=text]").value'), '')
    assert.equal(
      await a.js('document.querySelector("dialog").innerText.includes("Three of us")'),
      false,
    )
    await send(a, 'Welcome to the four of us.')
    await d.has('Off by one', '.threadList')
    await d.click('.openChat')
    await d.has('Welcome to the four of us.', '.bubbles')
    assert.equal(await d.js('document.body.innerText.includes("Three of us")'), false)
    const [earlier, later] = [...r.net.events.values()].filter((e) => e.body.type === 'mail')
    const newcomer = [...r.net.people.keys()].at(-1)
    assert.equal(earlier.body.members.includes(newcomer), false)
    assert.equal(
      earlier.body.box.keys.some((k) => k.slot === newcomer),
      false,
    )
    assert.ok(later.body.members.includes(newcomer))
    await a.closeModal()
    await a.wait('document.querySelectorAll(".openChat .groupFace").length===2')
    await a.has('3 people', 'main')
    await a.has('4 people', 'main')
    await a.snap('group-expanded')
    await a.click('.openChat:nth-child(2)')
    await a.has('Three of us here today.', '.bubbles')
    assert.equal(
      await a.js('document.querySelector("dialog [name=text]").value'),
      'A private draft for later',
    )
    await a.click('.chatMembers summary')
    await a.button('Add people')
    await a.click('.pickPerson input')
    await a.has('already have a conversation', 'dialog')
    await a.button('Continue with this group')
    await a.has('Welcome to the four of us.', '.bubbles')
    await a.clean()
    await d.clean()
  },
)

test(
  'a shared service returns seen marks without sending an alertable chat message',
  options,
  async (t) => {
    const { join, r } = await groupSite(t)
    const a = await join('Robin')
    const b = await join('Avery')
    await connectRelay(a, b, r)
    await a.button('Messages')
    await a.button('Message')
    await send(a, 'Hi from the park')
    await a.has('Saved by the service', '.copyStatus')
    await b.button('Open conversation')
    await b.has('Hi from the park', '.bubbles')
    await a.has('Seen', '.copyStatus summary')
    assert.equal([...r.net.events.values()].filter((e) => e.body.type === 'mail').length, 1)
    assert.equal(await a.js('document.querySelectorAll(".messageLine").length'), 1)
    await a.clean()
    await b.clean()
  },
)
