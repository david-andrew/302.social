// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab } from './flows.mjs'
import { serve } from '../server.mjs'

async function example() {
  const { Network } = await import('/protocol/network.js')
  const { identity } = await import('/protocol/events.js')
  const { prepareMail } = await import('/protocol/mail.js')
  const net = new Network()
  const names = ['Avery', 'Blair', 'Casey', 'Drew']
  const keys = await Promise.all(names.map(() => identity()))
  const id = (i) => keys[i].id
  const send = async (i, body) => net.ingest(await net.make(keys[i], body))
  for (const [i, name] of names.entries())
    await send(i, { type: 'profile', name, bio: '', box: keys[i].box })
  for (const [i, j] of [
    [0, 1],
    [1, 2],
    [2, 3],
  ]) {
    await send(i, { type: 'meet', to: id(j), epoch: [] })
    await send(j, { type: 'meet', to: id(i), epoch: [] })
  }
  await send(
    3,
    await prepareMail(net, keys[3], [id(0), id(3)], { mode: 'message', text: 'Bring a book.' }),
  )
  await send(
    1,
    await prepareMail(net, keys[1], [id(0), id(1), id(2)], {
      mode: 'message',
      text: 'Supper at six.',
    }),
  )
  return { net, keys, me: keys[0], photos: new Map(), art: new Map() }
}

test('another direct link adds a second way in, and a preview explains which conversations would close', async (t) => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/app/demo.js')
      return res
        .writeHead(200, { 'Content-Type': 'text/javascript' })
        .end('export ' + example.toString())
    return serve(req, res)
  })
  const a = await tab(site)
  await a.go('/mock/')
  await a.ready()
  await a.size(375, 812)
  await a.button('Profile')
  assert.ok(!(await a.js('document.querySelector("main").innerText.includes("false")')))
  await a.button('My network')
  await a.has('0 of 3 with a second route', 'main')
  await a.button('Explore your paths')
  await a.has('Another way in', 'dialog')
  await a.has('Casey', 'dialog')
  await a.snap('reach')
  await a.button('3 links · 1 person')
  await a.has('Drew', 'dialog')
  await a.button('Back to overview')
  await a.button('Direct · 1 person')
  await a.button('View path')
  await a.has('Blair', 'dialog')
  await a.button('Unlink or block')
  await a.has('2 conversations would close (1 group)', 'dialog')
  await a.has('lose contact with 2 people', 'dialog')
  await a.snap('cut')
  await a.closeModal()
  await a.button('Explore your paths')
  await a.button('See their profile')
  await a.button('Link in person')
  await a.button('We’re together · Confirm')
  await a.button('Simulate their confirmation')
  await a.has('You’re linked!', 'dialog')
  await a.closeModal()
  await a.has('3 of 3 with a second route', 'main')
  await a.click('.milestones summary')
  await a.has('Complete a triangle', 'main')
  await a.button('Explore your paths')
  await a.button('Direct · 2 people')
  await a.click('dialog[open] .person button[title="Blair"]')
  await a.button('Unlink or block')
  await a.has('You can still reach Blair through Casey', 'dialog')
  await a.has('1 conversation would close (1 group)', 'dialog')
  await a.snap('cut-after')
  await a.button('Remove direct link')
  await a.has('Direct link removed.')
  await a.button('Messages')
  await a.has('Bring a book.', 'main')
  await a.has('Supper at six.', 'main')
  await a.clean()
})
