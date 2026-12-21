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
  await a.has('1 link to check again')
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
