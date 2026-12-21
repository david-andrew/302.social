// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict'
import test from 'node:test'
import { Session } from '../docs/app/session.js'
import { view } from '../docs/app/views.js'
import { activityItems, readingWindow } from '../docs/app/activity.js'
import { consensus } from '../docs/protocol/consensus.js'
import { translation } from '../docs/protocol/translations.js'
import { fixture } from './browser.mjs'
import { tab, connect } from './flows.mjs'
import { localOnly, localSite, redirectLocal, turnOn, connected } from './rendezvous.mjs'

test('a page holds back arrivals without retaining a removed item or its old text', () => {
  const rows = [{ id: 1 }, { id: 2 }, { id: 3 }]
  const first = readingWindow(null, rows)
  const next = readingWindow(first.ids, [{ id: 4 }, { id: 2, text: 'current' }, rows[2]])
  assert.equal(next.waiting, 1)
  assert.deepEqual(next.items, [{ id: 2, text: 'current' }, rows[2]])
  assert.deepEqual([...next.ids], [2, 3])
  assert.deepEqual(readingWindow(next.ids, [rows[0]]).items, [rows[0]])
})

test('only visible comments to me and discussions I follow are included, with requests and responses', async () => {
  const s = await Session.sample()
  const list = () => activityItems(s, view(s))
  const has = (item) => list().some((row) => row.id === item.id)
  const [me, peer, third] = s.demo.keys
  const post = await s.send({ type: 'post', topic: 'Sports', text: 'Running tomorrow?', place: '' })
  const answer = await s.send({ type: 'reply', parent: post.id, text: 'Yes' }, peer)
  const nested = await s.send({ type: 'reply', parent: answer.id, text: 'Save me a spot.' }, third)
  assert.ok(has(answer) && !has(nested))
  const before = s.net.tip
  await s.toggle('watching', post.id)
  await s.toggle('seenActivity', answer.id)
  assert.equal(s.net.tip, before)
  assert.ok(has(nested))
  await s.toggle('muted', peer.id)
  assert.ok(!has(nested) && !has(answer))
  await s.toggle('muted', peer.id)
  const point = await s.send(consensus.event({ type: 'claim', text: 'The track is open.' }))
  const response = await s.send(
    consensus.event({
      type: 'point',
      parent: point.id,
      relation: 'support',
      text: 'It opened today.',
    }),
    peer,
  )
  const request = await s.send(
    translation.event({
      type: 'request',
      target: post.id,
      language: 'ja',
      active: true,
      revision: 1,
    }),
    third,
  )
  const japanese = await s.send(
    translation.event({
      type: 'version',
      target: post.id,
      language: 'ja',
      text: '明日走りませんか？',
    }),
    peer,
  )
  assert.ok(has(request) && has(japanese) && has(response))
  assert.equal(
    list().some((row) => row.author === me.id),
    false,
  )
  await s.send(translation.event({ type: 'withdraw', version: japanese.id }), peer)
  assert.equal(has(japanese), false)
  await s.send({ type: 'remove', parent: post.id })
  assert.ok(!has(request) && !has(answer) && !has(nested))
})

test('read and clear followed replies privately on a small screen', async (t) => {
  const a = await tab(await fixture(t))
  await a.go('/mock/')
  await a.ready()
  await a.size(360, 800)
  await a.button('Open 3 replies')
  await a.button('Follow replies')
  await a.has('Following replies', 'dialog')
  await a.closeModal()
  await a.button('Catch up')
  await a.has('By Sentinel Beach?', 'dialog')
  await a.snap('catch-up')
  await a.click('.activityCard')
  await a.wait('!!document.querySelector("dialog .matchedReply")')
  await a.button('Back')
  await a.button('Mark this page as seen')
  await a.has('You’re caught up.', 'dialog')
  await a.button('Seen')
  await a.has('By Sentinel Beach?', 'dialog')
  await a.button('Move this page to New')
  await a.has('Nothing marked as seen', 'dialog')
  await a.button('New')
  await a.has('By Sentinel Beach?', 'dialog')
  await a.closeModal()
  await a.button('Open 3 replies')
  await a.button('Following replies')
  await a.has('Follow replies', 'dialog')
  await a.closeModal()
  await a.button('Catch up')
  assert.ok(
    !(await a.js('document.querySelector("dialog").innerText.includes("By Sentinel Beach?")')),
  )
  await a.clean()
})

test(
  'a real incoming post waits for the reader but a reply to their post is available right away',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await tab(site),
      b = await tab(site)
    for (const [p, name] of [
      [a, 'Bo'],
      [b, 'Cal'],
    ]) {
      await redirectLocal(p)
      await p.enroll(name)
    }
    await connect(a, b)
    await turnOn(a)
    await turnOn(b)
    await connected(a)
    await connected(b)
    await a.button('New post')
    await a.fill('text', 'Is the upstairs room open?')
    await a.button('Post publicly')
    await b.has('Is the upstairs room open?', 'main')
    await b.button('Open 0 replies')
    await b.fill('reply', 'It closes at eight.')
    await b.button('Post reply')
    await b.has('It closes at eight.', 'dialog')
    await b.closeModal()
    await a.has('1 reply', 'main')
    await a.js('document.querySelector("main [data-action=bookmark]").focus()')
    await b.button('New post')
    await b.fill('text', 'Take the side stairs.')
    await b.button('Post publicly')
    await b.has('Take the side stairs.', 'main')
    await a.has('1 new', 'main')
    assert.equal(await a.js('document.activeElement.dataset.action'), 'bookmark')
    assert.ok(!(await a.js('document.querySelector("main").innerText.includes("side stairs")')))
    await a.button('Catch up')
    await a.has('It closes at eight.', 'dialog')
    await a.button('Show 1 new post')
    await a.has('Take the side stairs.', 'main')
    await a.clean()
    await b.clean()
  },
)
