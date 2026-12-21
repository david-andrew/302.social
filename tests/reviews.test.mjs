// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab } from './flows.mjs'
import { serve } from '../server.mjs'

// An isolated fictional graph. No reports are made against the public sample
// or stored on a relay.
async function example() {
  const { Network } = await import('/protocol/network.js')
  const { identity } = await import('/protocol/events.js')
  const { prepareMail } = await import('/protocol/mail.js')
  const net = new Network()
  const names = ['Reader', 'Ari', 'Blair', 'Casey', 'Drew', 'Eli', 'Flo']
  const keys = await Promise.all(names.map(() => identity()))
  const stamp = Date.now()
  const add = async (i, b, age = 0) =>
    net.ingest(await net.make(keys[i], b, stamp - age * 86400000))
  for (const [i, name] of names.entries()) {
    await add(i, { type: 'profile', name, bio: '', box: keys[i].box }, 120)
  }
  for (const i of [1, 2, 3, 6]) {
    for (const [x, y] of [
      [0, i],
      [i, 0],
    ])
      await add(x, { type: 'meet', to: keys[y].id, epoch: [] }, i === 6 ? 105 : 3)
  }
  await add(3, { type: 'post', text: 'First post from Casey', place: '', topic: '' })
  await add(
    3,
    await prepareMail(net, keys[3], [keys[0].id, keys[3].id].sort(), {
      mode: 'message',
      text: 'Private preview from Casey',
    }),
  )
  for (const i of [1, 2]) await add(i, { type: 'report', to: keys[3].id, reason: 'Spam' })
  return { net, me: keys[0], keys, photos: new Map(), art: new Map() }
}

test('review reports privately, temporarily fold posts and previews, and snooze an old link', async (t) => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/app/demo.js')
      return res
        .writeHead(200, { 'Content-Type': 'text/javascript' })
        .end('export ' + example.toString())
    return serve(req, res)
  })
  const a = await tab(site)
  await a.go('/mock/')
  await a.has('First post from Casey')
  await a.button('My network')
  await a.has('1 profile with new reports')
  await a.has('Check in with Flo', '.reviewLink')
  await a.click('.reviewLink')
  await a.has('2 new reports')
  await a.button('Remind me in 30 days')
  await a.has('Reminders for later', 'dialog')
  await a.js('document.querySelector("[name=pauseReports]").value="2"')
  await a.button('Save check-in preferences')
  await a.has('preferences saved')
  await a.closeModal()
  await a.button('Home')
  await a.has('Post paused for review', 'main')
  assert.ok(
    !(await a.js('document.querySelector("main").innerText.includes("First post from Casey")')),
  )
  await a.button('Show this post')
  await a.has('First post from Casey', 'main')
  await a.button('Messages')
  await a.has('Preview paused', 'main')
  assert.ok(
    !(await a.js(
      'document.querySelector("main").innerText.includes("Private preview from Casey")',
    )),
  )
  await a.button('Message Casey')
  await a.has('Private preview from Casey', 'dialog')
  await a.closeModal()
  await a.button('Home')
  await a.button('Review reports')
  await a.has('2 separate paths', 'dialog')
  await a.click('.routeReview summary')
  await a.has('We look for paths', 'dialog')
  await a.size(375, 816)
  await a.snap('review')
  assert.ok(
    await a.js(
      'document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth+1',
    ),
  )
  await a.button('Mark as reviewed')
  await a.has('You reviewed these reports', 'dialog')
  await a.closeModal()
  await a.has('First post from Casey', 'main')
  await a.button('Messages')
  await a.has('Private preview from Casey', 'main')
  await a.button('My network')
  await a.click('.reviewLink')
  await a.has('No new reports', 'dialog')
  await a.has('No links are due', 'dialog')
  await a.closeModal()
  await a.button('Home')
  await a.button('View Casey')
  await a.button('Report')
  await a.click('[value=Spam]')
  await a.click('[name=seen]')
  await a.button('Share public report')
  await a.button('Unlink or block')
  await a.button('Block this person')
  await a.button('My network')
  await a.click('.reviewLink')
  await a.has('Your public reports', 'dialog')
  await a.button('Manage')
  await a.has('Your report about Casey', 'dialog')
  await a.button('Withdraw report')
  await a.has('Report withdrawn')
  assert.ok(
    !(await a.js('document.querySelector("dialog").innerText.includes("Your public reports")')),
  )
  await a.closeModal()
  await a.button('Blocked')
  await a.has('Casey', 'main')
  await a.clean()
})

test('compare a proposed route without connecting, then rehearse an in-person link and see the extra path', async (t) => {
  async function example() {
    const { Network } = await import('/protocol/network.js')
    const { identity } = await import('/protocol/events.js')
    const net = new Network()
    const names = ['Reader', 'Ari', 'Blair', 'Casey', 'Drew']
    const keys = await Promise.all(names.map(() => identity()))
    const add = async (i, body) => net.ingest(await net.make(keys[i], body))
    for (const [i, name] of names.entries())
      await add(i, { type: 'profile', name, bio: '', box: keys[i].box })
    for (const [one, two] of [
      [0, 1],
      [1, 2],
      [1, 4],
      [0, 3],
    ]) {
      await add(one, { type: 'meet', to: keys[two].id, epoch: [] })
      await add(two, { type: 'meet', to: keys[one].id, epoch: [] })
    }
    for (const i of [2, 4]) await add(i, { type: 'report', to: keys[3].id, reason: 'Spam' })
    return { net, keys, me: keys[0], photos: new Map(), art: new Map() }
  }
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
  await a.size(360, 840)
  await a.button('My network')
  const review = async () => {
    await a.click('.reviewLink')
    await a.button('Review')
    await a.click('dialog .routeReview summary')
  }
  await review()
  await a.has('Spam · 1 separate path', 'dialog')
  await a.button('Preview a new link')
  await a.has('After linking · 2 separate paths', 'dialog')
  assert.equal(await a.js('document.querySelectorAll(".previewRoutes .path").length'), 3)
  const label = () => a.js('document.querySelector("dialog .person button").title')
  const one = await label()
  await a.snap('new-link')
  await a.button('Another option · 1 of 2')
  assert.notEqual(await label(), one)
  await a.closeModal()
  await review()
  await a.has('Spam · 1 separate path', 'dialog')
  await a.button('Preview a new link')
  await a.button('View profile')
  await a.button('Link in person')
  await a.button('We’re together · Confirm')
  await a.button('Simulate their confirmation')
  await a.has('You’re linked!', 'dialog')
  await a.closeModal()
  await review()
  await a.has('Spam · 2 separate paths', 'dialog')
  assert.ok(
    await a.js('!document.querySelector("dialog").innerText.includes("Preview a new link")'),
  )
  await a.clean()
})

test('a private check compares recent and older paths without changing a link or conversation', async (t) => {
  async function example() {
    const { Network } = await import('/protocol/network.js')
    const { identity } = await import('/protocol/events.js')
    const net = new Network()
    const names = ['Sky', 'Blair', 'Ari', 'Casey']
    const keys = await Promise.all(names.map(() => identity()))
    const now = Date.now()
    const add = async (i, body, days) =>
      net.ingest(await net.make(keys[i], body, now - days * 86400000))
    for (const [i, name] of names.entries())
      await add(i, { type: 'profile', name, bio: '', box: keys[i].box }, 300)
    for (const [one, two, days] of [
      [0, 3, 140],
      [0, 1, 80],
      [0, 2, 50],
      [1, 3, 20],
      [2, 3, 10],
    ]) {
      await add(one, { type: 'meet', to: keys[two].id, epoch: [] }, days)
      await add(two, { type: 'meet', to: keys[one].id, epoch: [] }, days)
    }
    return { net, keys, me: keys[0], photos: new Map(), art: new Map() }
  }
  const site = await fixture(t, (req, res) => {
    if (req.url === '/app/demo.js')
      return res
        .writeHead(200, { 'Content-Type': 'text/javascript' })
        .end('export ' + example.toString())
    return serve(req, res)
  })
  const a = await tab(site)
  await a.size(360, 800)
  await a.go('/mock/')
  await a.ready()
  await a.button('My network')
  await a.click('.person button[title="Casey"]')
  await a.button('Check our paths')
  await a.has('2 separate paths', 'dialog')
  await a.has('Oldest check-in', 'dialog')
  assert.equal(await a.js('document.querySelectorAll(".previewRoutes .path").length'), 2)
  assert.equal(
    await a.js('document.querySelector("dialog").innerText.includes("Direct link")'),
    false,
  )
  await a.snap('profile-paths')
  const choose = async (days) =>
    a.js(
      '(()=>{const s=document.querySelector("[name=checkedWithin]");s.value="' +
        days +
        '";s.focus();s.dispatchEvent(new Event("change"))})()',
    )
  await choose(30)
  await a.has('Every path includes an older link.', 'dialog')
  assert.equal(await a.js('document.activeElement.name'), 'checkedWithin')
  await a.button('Include older links')
  await a.has('3 separate paths', 'dialog')
  await a.has('Direct link', 'dialog')
  await choose(365)
  await a.has('3 separate paths', 'dialog')
  assert.ok(
    await a.js(
      'document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth+1',
    ),
  )
  await a.button('Blair')
  await a.has('Last confirmed', 'dialog')
  await a.button('Back')
  assert.equal(await a.js('document.querySelector("[name=checkedWithin]").value'), '365')
  await a.button('Back')
  await a.button('Message')
  await a.has('Casey', 'dialog')
  await a.clean()
})
