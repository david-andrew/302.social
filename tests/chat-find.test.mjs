// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, phrase } from './flows.mjs'
import { matchMessage } from '../docs/app/chat-find.js'
import { conversationPage, pageSize } from '../docs/app/conversations.js'

test('a private filter searches the words people can read and never mistakes an attachment for text', () => {
  const message = { mode: 'message', text: 'Here is a page (https://example.org/news?q=abc).' }
  assert.equal(matchMessage(message, 'Dev', 'link', 'eXample').host, 'example.org')
  assert.equal(matchMessage(message, 'Dev', 'link', 'another site'), undefined)
  const photo = { mode: 'photo', alt: 'Café ticket', text: '', data: 'secret-image-bytes' }
  assert.equal(matchMessage(photo, 'Lin', 'photo', 'cafe\u0301').excerpt, 'Café ticket')
  assert.equal(matchMessage(photo, 'Lin', 'photo', 'secret'), undefined)
  assert.equal(matchMessage(photo, 'Lin', 'link', ''), undefined)
  assert.equal(matchMessage(photo, 'Lin', 'voice', 'Lin'), undefined)
  assert.equal(
    matchMessage({ mode: 'voice', duration: 50, data: 'clip', text: '' }, 'Lin', 'voice', 'LIN')
      .excerpt,
    'Voice notes',
  )
  const letter = {
    mode: 'letter',
    text: 'A '.repeat(4000) + 'end of the story',
    subject: 'Chicago',
  }
  assert.ok(matchMessage(letter, 'Dev', 'letter', 'end of').excerpt.includes('end of the story'))
  assert.equal(matchMessage(letter, 'Dev', 'all', 'chicago').excerpt.slice(0, 7), 'Chicago')
  assert.equal(matchMessage(letter, 'Dev', 'message', ''), undefined)
})
test('a large thread opens to the first unread message, moves to one result and always stays bounded', () => {
  const items = Array.from({ length: 181 }, (_, i) => ({ id: 'id' + i }))
  const thread = { items, unread: [items[6], items[180]] }
  const chat = {}
  const first = conversationPage(chat, thread)
  assert.ok(first.visible.includes(items[6]))
  assert.equal(first.visible.length, pageSize)
  const selected = items[125]
  chat.target = selected.id
  const next = conversationPage(chat, thread)
  assert.ok(next.visible.includes(selected))
  delete chat.target
  items.unshift({ id: 'earlier' })
  const later = conversationPage(chat, thread)
  assert.deepEqual(later.visible, next.visible)
  chat.scrollToEnd = true
  const last = conversationPage(chat, thread)
  assert.deepEqual(last.visible, items.slice(-pageSize))
})

// A full signed transcript without dozens of typing and file exchanges.
async function makeChat(passphrase) {
  const { Session } = await import('/app/session.js')
  const { identity } = await import('/protocol/events.js')
  const { prepareMail } = await import('/protocol/mail.js')
  const s = await Session.create('Jess', passphrase)
  const net = s.net.copy()
  const add = async (key, body) => net.ingest(await net.make(key, body), true)
  const sam = await identity(),
    dev = await identity()
  for (const [key, name] of [
    [sam, 'Sam'],
    [dev, 'Dev'],
  ]) {
    await add(key, { type: 'profile', name, bio: '', box: key.box })
    const epoch = net.epoch(key.id, s.me.id)
    await add(key, { type: 'meet', to: s.me.id, epoch })
    await add(s.me, { type: 'meet', to: key.id, epoch })
  }
  const group = [s.me.id, sam.id, dev.id]
  const send = async (key, data, people = group) =>
    add(
      key,
      await prepareMail(net, key, people, {
        mode: 'message',
        ...(people.length > 2 ? { group: 'Newsroom' } : {}),
        ...data,
      }),
    )
  const privateMessage = await send(sam, { text: 'Just us two. https://example.com/off-topic' }, [
    sam.id,
    s.me.id,
  ])
  const shared = await send(dev, { text: 'Old news https://example.org/first-day' })
  await send(sam, {
    mode: 'letter',
    subject: 'Meeting notes',
    text: 'The location has moved to Orchard Street.',
  })
  for (let i = 1; i <= 44; i++)
    await send(dev, { text: 'Dispatch ' + i + ' from the evening meetup.' })
  await send(sam, { text: 'A different conversation.', reply: privateMessage.id })
  await send(sam, { text: 'My reply a week later.', reply: shared.id })
  await s.persist(net)
  s.close()
}
test('search and quoted replies jump across pages in the exact group, preserving the draft', async (t) => {
  const site = await fixture(t)
  const p = await tab(site, { width: 375, height: 812 })
  await p.js('(' + makeChat.toString() + ')(' + JSON.stringify(phrase) + ')')
  await p.go()
  await p.fill('password', phrase)
  await p.button('Unlock')
  await p.button('Messages')
  await p.has('Newsroom', '.threadList')
  await p.click('.openChat:has(.groupFace)')
  await p.has('Old news', '.bubbles')
  await p.has('Newer messages', 'dialog')
  assert.equal(await p.js('document.querySelectorAll(".messageLine").length'), 40)
  await p.button('Latest')
  await p.has('My reply a week later.', '.bubbles')
  await p.has('Old news', '.quotedMessage')
  assert.equal(await p.js('document.querySelectorAll(".quotedMessage").length'), 1)
  await p.snap('quote-mobile')
  await p.button('Go to first unread')
  await p.wait('!!document.querySelector(".foundMessage")')
  await p.has('Newer messages', 'dialog')
  await p.button('Latest')
  await p.has('My reply a week later.', '.bubbles')
  await p.click('.quotedMessage')
  await p.has('Old news', '.foundMessage')
  await p.button('Back to reply')
  await p.has('My reply a week later.', '.foundMessage')
  await p.fill('text', 'Unsent idea for tomorrow')
  await p.button('Find in chat')
  await p.has('20 matches', 'dialog')
  await p.button('Search earlier messages')
  await p.has('Dispatch 20', '.foundList')
  await p.button('Links')
  await p.has('1 match in 48', 'dialog')
  await p.has('example.org', '.foundList')
  assert.ok(!(await p.js('document.querySelector("dialog").innerText.includes("off-topic")')))
  assert.equal(await p.js('document.querySelectorAll(".foundList a, .foundList img").length'), 0)
  await p.snap('chat-links')
  await p.click('.foundEntry')
  await p.has('Old news', '.foundMessage')
  await p.snap('chat-found')
  assert.equal(
    await p.js('document.querySelector("[name=text]").value'),
    'Unsent idea for tomorrow',
  )
  await p.size(320, 465)
  await p.wait('!!document.querySelector("dialog[data-compact] .chatSettings[hidden]")')
  await p.js('document.querySelector("dialog [name=text]").focus()')
  await p.snap('chat-keyboard')
  assert.ok(
    await p.js(
      'document.querySelector(".sendLine button[type=submit]").getBoundingClientRect().bottom<=innerHeight && document.querySelector("dialog").scrollWidth<=innerWidth',
    ),
  )
  await p.button('Chat controls')
  await p.has('Who can read this?', 'dialog')
  await p.size(390, 800)
  await p.wait('!document.querySelector("dialog[data-compact]")')
  await p.button('Find in chat')
  await p.fill('chatSearch', 'just us two')
  await p.has('No matches', 'dialog')
  await p.fill('chatSearch', 'orchard')
  await p.button('Letters')
  await p.has('Orchard Street', '.foundList')
  await p.click('.foundEntry')
  await p.has('Orchard Street', '.foundMessage .privateLetter[open]')
  await p.button('Newer messages')
  await p.has('My reply a week later.', '.bubbles')
  await p.button('Earlier messages')
  await p.has('Old news', '.bubbles')
  assert.equal(
    await p.js('performance.getEntriesByType("resource").some(e=>e.name.includes("example.org"))'),
    false,
  )
  assert.equal(await p.js('location.search+location.hash'), '')
  await p.clean()
})
