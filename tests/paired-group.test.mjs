// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { tab, connectRelay, phrase } from './flows.mjs'
import { phone, options, setup, create, confirm, getInvite } from './invited.mjs'
import { pair, deviceMenu, secondPhrase } from './pair.mjs'

const send = async (p, text) => {
  await p.fill('text', text)
  await p.button('Send message')
  await p.has(text, '.bubbles')
}
const group = async (p, label) => {
  await p.button('Messages')
  await p.has(label, '.threadList')
  await p.click('.openChat:has(.groupFace)')
  await p.has(label, 'dialog')
}

test(
  'a second device joins an existing group, catches up across service restarts and loses access on retirement',
  options,
  async (t) => {
    const shared = await setup(t)
    const { site, base } = shared
    const join = async (url, name) => {
      const p = await tab(site, phone)
      await create(p, url, name)
      await confirm(p)
      return p
    }
    const resume = async (p, password = phrase) => {
      const next = await tab(site, { ...phone, context: p.context })
      await next.fill('password', password)
      await next.button('Unlock')
      await next.ready()
      return next
    }
    let ari = await join(shared.url, 'Ari')
    let blair = await join(await getInvite(ari), 'Blair')
    let chris = await join(await getInvite(ari), 'Chris')
    await connectRelay(ari, blair, shared.r)
    await connectRelay(blair, chris, shared.r)
    const thread = 'News desk'
    const before = 'Reading for later https://example.org/local'
    const after = 'Reply from the second device'
    const reviewed = 'Got your reply'
    const latest = 'Ready after the restart'
    const final = 'Back on just the phone'
    await blair.button('Messages')
    await blair.button('New group')
    await blair.fill('group', thread)
    await blair.click('.pickPerson:nth-child(1) input')
    await blair.click('.pickPerson:nth-child(2) input')
    await blair.button('Start conversation')
    await blair.has('Your shared service carries encrypted messages', '.chatInfo')
    await send(blair, before)
    assert.doesNotMatch(
      await blair.js('document.querySelector(".chatInfo").innerText'),
      /shared history/,
    )
    assert.ok(await blair.js('!document.querySelector(".chatDelivery").checkVisibility()'))
    await blair.button('Who can read this?')
    await blair.has('Your shared service carries encrypted messages', 'dialog')
    await blair.button('Back to conversation')
    await ari.wait('!!document.querySelector("nav [data-unread]")')
    await chris.close()
    let other = await tab(site, phone)
    await pair(ari, other, base, true)
    assert.equal(shared.r.net.people.size, 3)
    assert.equal(shared.r.net.devices.size, 1)
    await ari.close()
    await group(other, thread)
    await other.has(before, '.bubbles')
    await other.has('Your shared service carries encrypted messages', '.chatInfo')
    await send(other, after)
    assert.doesNotMatch(
      await other.js('document.querySelector(".chatInfo").innerText'),
      /shared history/,
    )
    await blair.has(after, '.bubbles')
    await blair.has('New receiving device for Ari', 'dialog')
    await blair.button('Review devices first')
    await blair.has('1 device added.', 'dialog')
    await blair.button('Use these devices')
    await send(blair, reviewed)
    await other.has(reviewed, '.bubbles')
    await blair.clean()
    await other.clean()
    await other.close()
    await blair.close()
    await shared.restart()
    chris = await resume(chris)
    await group(chris, thread)
    await chris.has(before, '.bubbles')
    await chris.has(after, '.bubbles')
    await send(chris, latest)
    await chris.close()
    other = await resume(other, secondPhrase)
    await group(other, thread)
    await other.has(latest, '.bubbles')
    await other.snap('paired-catchup')
    await other.clean()
    ari = await resume(ari)
    await group(ari, thread)
    await ari.has(after, '.bubbles')
    await ari.has(latest, '.bubbles')
    await ari.closeModal()
    await deviceMenu(ari)
    await ari.button('Lost a device?')
    await ari.button('Remove Living room laptop')
    await ari.fill('currentPassword', phrase)
    await ari.button('Remove device')
    await ari.has('Device removed', 'dialog')
    await ari.has('Your service has the change.', 'dialog')
    // The private service denies this device before it can read its own
    // signed revocation. Don't infer a reason from the denial alone.
    await other.has('Your service stopped accepting this device', '.gate')
    assert.equal(await other.js('document.querySelector("dialog [name=text]")'), null)
    assert.deepEqual(site.errors.splice(0), [
      'Failed to load resource: the server responded with a status of 401 (Unauthorized)',
      'Failed to load resource: the server responded with a status of 403 (Forbidden)',
    ])
    await ari.closeModal()
    blair = await resume(blair)
    await group(blair, thread)
    await send(blair, final)
    await group(ari, thread)
    await ari.has(final, '.bubbles')
    assert.ok(!(await other.js('document.body.innerText.includes("Back on just the phone")')))
    const stored = JSON.stringify([...shared.r.net.events.values()])
    for (const line of [thread, before, after, reviewed, latest, final, 'Living room laptop'])
      assert.ok(!stored.includes(line))
    await blair.clean()
    await other.clean()
    await ari.clean()
  },
)
