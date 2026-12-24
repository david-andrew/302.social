// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { serve } from '../server.mjs'
import { fixture } from './browser.mjs'
import { tab, phrase, connect, transfer } from './flows.mjs'
import { identity } from '../docs/protocol/events.js'
import { readTransferText } from '../docs/protocol/transfer.js'
import { pair } from './pair.mjs'

const relaySource = new URL('../../llap/protocol/relay.js', import.meta.url)
const options = { skip: !existsSync(relaySource) }
async function setup(t) {
  const { relay } = await import(relaySource)
  const r = await relay(':memory:')
  t.after(() => r.close())
  const traffic = []
  const site = await fixture(t, (req, res) => {
    if (!req.url.startsWith('/v1/')) return serve(req, res)
    traffic.push([req.method, req.url])
    return r.handle(req, res)
  })
  const a = await tab(site)
  await site.call('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: site.profile,
    eventsEnabled: true,
    browserContextId: a.context,
  })
  async function file(name) {
    const path = join(site.profile, name)
    for (let i = 0; i < 120 && !existsSync(path); i++) await delay(25)
    return path
  }
  return { site, a, r, file, traffic }
}

async function publish(a, text) {
  await a.button('Write a public post')
  await a.fill('text', text)
  await a.button('Post publicly')
  await a.has(text, 'main')
  await a.wait('!document.querySelector("dialog[open]")')
}
async function settings(a) {
  await a.button('Account and settings')
  await a.button('Shared relay')
}
async function unlock(a) {
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.ready()
}
async function preview(a, site) {
  await a.fill('server', site.url)
  await a.button('Check relay')
  await a.has('History matches', 'dialog')
}

test(
  'move an existing browser profile to a verified relay without uploading anything during setup',
  options,
  async (t) => {
    const { a, site, r, file, traffic } = await setup(t)
    await a.enroll('Maya')
    await publish(a, 'The orchard in bloom')
    await a.button('Write a public post')
    await a.fill('text', 'Private unfinished directions')
    await a.click('dialog .writingActions summary')
    await a.button('Save draft')
    await a.wait('!document.querySelector("dialog[open]")')
    await a.size(375, 812)
    await settings(a)
    await a.fill('server', site.url)
    await a.button('Check relay')
    await a.has('missing some of your signed history', '.toast.problem')
    await a.click('.toast.problem')
    assert.equal(r.net.events.size, 0)
    await a.button('Prepare a new relay')
    await a.button('Prepare relay files')
    assert.equal(await a.js('document.querySelector("[name=permission]").validity.valid'), false)
    await a.click('[name=permission]')
    await a.button('Prepare relay files')
    await a.has('Set up your relay', 'dialog')
    await a.snap('relay-setup')
    const command = await a.js('document.querySelector("[name=setup]").value')
    const match = command.match(
      /^node examples\/init-relay.js --public-history 302-update\.llap new\.sqlite '(.*)'$/,
    )
    assert.ok(match)
    const pin = JSON.parse(match[1])
    assert.deepEqual(Object.keys(pin), ['root', 'tip'])
    await a.button('Save signed file')
    const bytes = await readFile(await file('302-update.llap'))
    assert.ok(!bytes.toString().includes('Private unfinished directions'))
    assert.ok(!bytes.toString().includes(phrase))
    await r.initialize(bytes, pin)
    await a.button('Check an address')
    await preview(a, site)
    await a.snap('relay-match')
    await a.button('Use this relay')
    assert.equal(await a.js('document.querySelector("[name=trust]").validity.valid'), false)
    const third = await identity()
    assert.ok(traffic.every(([m]) => m === 'GET'))
    const change = await r.net.make(third, {
      type: 'profile',
      name: 'A new profile',
      bio: '',
      box: third.box,
    })
    const res = await fetch(site.url + '/v1/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(change),
    })
    assert.ok(res.ok)
    await a.click('[name=trust]')
    await a.button('Use this relay')
    await a.has('The relay changed', '.toast.problem')
    await a.click('.toast.problem')
    await a.button('Choose another address')
    await preview(a, site)
    await a.has('1 signed change to add', 'dialog')
    const other = await tab(site, { context: a.context })
    await unlock(other)
    await a.click('[name=trust]')
    await a.button('Use this relay')
    await a.has('Using the shared relay')
    await other.has('Welcome back')
    assert.equal(traffic.filter(([m]) => m === 'POST').length, 1)
    await a.go()
    await unlock(a)
    await a.has('The orchard in bloom', 'main')
    await a.button('Drafts')
    await a.has('Private unfinished directions', 'dialog')
    await a.button('Continue post')
    await a.button('Post publicly')
    await a.has('Private unfinished directions', 'main article')
    assert.equal(traffic.filter(([m]) => m === 'POST').length, 2)
    assert.equal(r.net.events.size, 4)
    assert.equal(r.net.people.get(pin.root).name, 'Maya')
    assert.equal([...r.net.events.values()].at(-1).author, pin.root)
    await a.clean()
  },
)

test(
  'leave an unreachable relay without losing drafts or resuming signatures until the history is reviewed',
  options,
  async (t) => {
    const { site, a, r, traffic } = await setup(t)
    await a.enroll('Morgan', site.url)
    await publish(a, 'Sent before losing service')
    await a.button('Write a public post')
    await a.fill('text', 'Only in this browser')
    await a.click('dialog .writingActions summary')
    await a.button('Save draft')
    await a.wait('!document.querySelector("dialog[open]")')
    const before = r.net.tip
    await a.js(
      'globalThis.actualFetch=fetch; globalThis.fetch=(url,options)=>String(url).includes("/v1/events")?Promise.reject(new Error("Connection lost")):actualFetch(url,options)',
    )
    await settings(a)
    await a.button('Check for updates')
    await a.has('can’t confirm the latest history', 'dialog')
    await a.button('Switch to browser only')
    assert.equal(await a.js('document.querySelector("[name=leave]").validity.valid'), false)
    await a.click('[name=leave]')
    await a.button('Switch to browser only')
    await a.has('Review your latest change', 'dialog')
    await a.has('Sent before losing service', 'dialog')
    await a.snap('relay-review')
    await a.button('Stay read-only')
    await a.has('Profile · Read-only', 'main')
    await a.go()
    await unlock(a)
    await a.has('Review your latest change', 'dialog')
    await a.button('Check with a relay')
    await preview(a, site)
    await a.click('[name=trust]')
    await a.button('Check and add changes')
    await a.has('Your copies agree', 'dialog')
    await a.button('Resume using this profile')
    assert.equal(await a.js('document.querySelector("[name=retired]").validity.valid'), false)
    await a.click('[name=retired]')
    await a.button('Resume using this profile')
    await a.has('Saved in this browser', 'main')
    await a.button('Drafts')
    await a.has('Only in this browser', 'dialog')
    await a.button('Continue post')
    await a.button('Post publicly')
    await a.has('Only in this browser', 'main article')
    assert.equal(r.net.tip, before)
    assert.equal(traffic.filter(([m]) => m === 'POST').length, 2)
    await a.clean()
  },
)

test(
  'friends with opposite offline orders can join the same relay, restart, pair a device and leave with their original histories',
  options,
  async (t) => {
    const { a, site, r, file, traffic } = await setup(t)
    const b = await tab(site),
      c = await tab(site)
    await a.enroll('Linden')
    await b.enroll('Sycamore')
    await connect(a, b)
    await publish(b, 'Two independent histories')
    await transfer(b, a)
    const packet = async (p) => {
      await p.button('Account and settings')
      await p.button('Exchange updates')
      const data = await readTransferText(await p.packet())
      await p.closeModal()
      return data
    }
    const old = await packet(b)
    await a.button('Account and settings')
    await a.button('Exchange updates')
    await a.button('Save update')
    const raw = await readFile(await file('302-update.llap'))
    const { sender, tip } = JSON.parse(raw)
    assert.notEqual(old.net.tip, tip)
    await r.initialize(raw, { root: sender, tip })
    assert.deepEqual(new Set(r.net.events.keys()), new Set(old.net.events.keys()))
    await a.closeModal()
    for (const p of [a, b]) {
      await settings(p)
      await preview(p, site)
      assert.equal(
        await p.js('document.querySelector("dialog").innerText.includes("a different order")'),
        p === b,
      )
      await p.click('[name=trust]')
      await p.button('Use this relay')
      await p.has('Using the shared relay')
    }
    assert.equal(traffic.filter(([m]) => m === 'POST').length, 0)
    await publish(a, 'Seen from both sides')
    await b.go()
    await unlock(b)
    await b.has('Seen from both sides', 'main')
    await publish(b, 'Replying after restart')
    await pair(b, c, site.url)
    await publish(c, 'From another device')
    await b.go()
    await unlock(b)
    await b.has('From another device', 'main')
    assert.equal(r.net.events.size, old.net.events.size + 4)
    await settings(b)
    await b.click('[name=leave]')
    await b.button('Switch to browser only')
    await b.has('Review your latest change', 'dialog')
    await b.click('[name=retired]')
    await b.button('Resume using this profile')
    await b.has('Saved in this browser', 'main')
    const now = await packet(b)
    assert.equal(now.sender, old.sender)
    assert.equal(now.net.checkpoints[old.net.events.size - 1], old.net.tip)
    assert.deepEqual(new Set(now.net.events.keys()), new Set(r.net.events.keys()))
    assert.notEqual(now.net.tip, r.net.tip)
    for (const p of [a, b, c]) await p.clean()
  },
)
