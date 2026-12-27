// SPDX-License-Identifier: AGPL-3.0-only
// Check the settings a preset leaves in the encrypted profile, never its
// wording. The inbox runs on loopback and outside contact is recorded.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { tab, phrase } from './flows.mjs'
import { unlockHere, onRelay, peopleSite } from './people-site.mjs'
import { pair, secondPhrase, openSync } from './pair.mjs'
import { saveBackup, openFile } from './backup.mjs'
import { inboxSite } from './inbox-site.mjs'

const phone = { width: 360, height: 760 }

// Open the saved copy the way a fresh unlock would, not the live session.
async function saved(p, password = phrase) {
  const read = async (password) => {
    const { stored, unlock } = await import('/app/vault.js')
    const { openDeviceSnapshot } = await import('/app/device-pages.js')
    const v = await stored()
    const { state } = await openDeviceSnapshot(await unlock(v, password), v.history)
    const transport = new Map(state.transport)
    const inbox = transport.get('inbox')
    return {
      live: state.live,
      sync: typeof inbox === 'string' ? 'on' : inbox === false ? 'off' : 'default',
      direct: transport.get('deviceSync') === true,
      ice: transport.get('ice') ?? null,
      confirmSaves: transport.get('confirmSaves') === true,
      lock: [v.sessionMode ?? 'tab', v.idleMinutes ?? 0, v.password.data],
    }
  }
  return p.js('(' + read.toString() + ')(' + JSON.stringify(password) + ')')
}
const connections = ({ lock, ...rest }) => rest

const open = async (p) => {
  await p.button('Account and settings')
  await p.click('.settingsMore:has(.presets) > summary')
}
const current = (p) => p.js('document.querySelector("dialog .presets").dataset.preset')
const becomes = (p, name) =>
  p.wait('document.querySelector("dialog .presets")?.dataset.preset===' + JSON.stringify(name))
const rows = (p) =>
  p.js(
    '[...document.querySelectorAll("dialog .presetChanges [data-setting]")].map(el=>el.dataset.setting)',
  )
async function review(p, name) {
  await p.wait('document.querySelector("dialog .presets")?.checkVisibility()')
  await p.click('dialog .presets [data-choice=' + name + ']')
  await p.wait('!document.querySelector("dialog .presets")')
}
async function choose(p, name) {
  await review(p, name)
  const changes = await rows(p)
  await p.click('dialog .stack > .primary')
  await becomes(p, name)
  return changes
}
async function fits(p) {
  for (const width of [320, 1120]) {
    await p.size(width, 800)
    assert.equal(
      await p.js(
        'document.documentElement.scrollWidth<=innerWidth && (d=>d.scrollWidth<=d.clientWidth)(document.querySelector("dialog"))',
      ),
      true,
      'overflow at ' + width,
    )
  }
}
async function shots(p, name) {
  for (const width of [360, 1120]) {
    await p.size(width, 900)
    await p.js('document.querySelectorAll(".toast").forEach(el=>el.remove())')
    await p.snap(name + '-' + width)
  }
}
async function directConnections(p) {
  await p.button('Calls and direct connections')
  await p.click('dialog [name=accept]')
  await p.button('Turn on direct connections')
  await p.has('Turn off direct connections', 'dialog')
  await p.button('Back')
}

test('a preset previews its changes, applies them together and reads as custom once one differs', async (t) => {
  const { site } = await inboxSite(t)
  const a = await tab(site, phone)
  await a.enroll('Wren')
  await open(a)
  assert.equal(await current(a), 'automatic')
  await a.has('How 302 runs on this device', 'dialog')
  const before = await saved(a)
  await shots(a, 'preset-automatic')
  await fits(a)

  await review(a, 'private')
  assert.deepEqual(await rows(a), ['mail', 'sync', 'ice'])
  await shots(a, 'preset-review-private')
  await fits(a)
  await a.button('Cancel')
  assert.equal(await current(a), 'automatic')
  assert.deepEqual(await saved(a), before)

  await choose(a, 'private')
  const strict = { live: false, sync: 'off', direct: false, ice: false, confirmSaves: false }
  assert.deepEqual(connections(await saved(a)), strict)
  await shots(a, 'preset-private')

  await directConnections(a)
  assert.equal(await current(a), 'custom')
  await shots(a, 'preset-custom')
  await fits(a)
  assert.deepEqual(await choose(a, 'private'), ['live'])
  assert.deepEqual(connections(await saved(a)), strict)

  // Turning on connections with other people stays a separate decision.
  assert.deepEqual(await choose(a, 'automatic'), ['mail', 'sync', 'ice'])
  assert.deepEqual(connections(await saved(a)), { ...strict, sync: 'default', ice: true })
  await directConnections(a)
  assert.equal(await current(a), 'automatic')
  assert.deepEqual((await saved(a)).lock, before.lock)
  await a.clean()
})

test('private stops contact from one device only and automatic starts syncing again', async (t) => {
  const { site } = await inboxSite(t)
  const a = await tab(site)
  let b = await tab(site, phone)
  await a.enroll('Juniper')
  await pair(a, b)
  await open(b)
  assert.equal(await current(b), 'automatic')
  await b.has('Sync my devices', 'dialog')
  await b.button('Sync my devices')
  await b.button('Turn off automatic sync here')
  await b.closeModal()
  await open(b)
  assert.equal(await current(b), 'custom')
  assert.deepEqual(await choose(b, 'automatic'), ['sync'])
  assert.equal((await saved(b, secondPhrase)).sync, 'on')
  await b.closeModal()
  await openSync(b)
  await b.has('Turn off automatic sync here', 'dialog')
  await b.closeModal()
  await open(b)
  await review(b, 'private')
  await shots(b, 'preset-review-paired')
  await fits(b)
  await b.button('Cancel')
  await choose(b, 'private')
  await b.close()

  b = await tab(site, { ...phone, context: b.context })
  await b.js(`(()=>{
    window.contacts = []
    const send = window.fetch, Socket = window.WebSocket
    window.fetch = (url, ...args) => {
      const target = new URL(url.url ?? url, document.baseURI)
      if (target.origin !== location.origin) contacts.push(target.href)
      return send(url, ...args)
    }
    window.WebSocket = function (url, ...args) { contacts.push(String(url)); return new Socket(url, ...args) }
  })()`)
  await unlockHere(b, secondPhrase)
  await delay(1500)
  assert.deepEqual(await b.js('contacts'), [])
  assert.equal(await b.js('!!document.querySelector(".syncProblem")'), false)
  await open(b)
  assert.equal(await current(b), 'private')
  await open(a)
  assert.equal(await current(a), 'automatic')

  await choose(b, 'automatic')
  await b.wait('contacts.length>0')
  await a.clean()
  await b.clean()
})

test('automatic leaves sync off after a restore until the person turns it on themselves', async (t) => {
  const { site } = await inboxSite(t)
  const a = await tab(site)
  const b = await tab(site, phone)
  await a.enroll('Rowan')
  await pair(a, b)
  const file = await saveBackup(site, a)
  await a.close()
  const c = await tab(site)
  await c.button('I have a profile')
  await openFile(c, file)
  await c.has('Restore your profile', 'dialog')
  await c.fill('password', phrase)
  await c.button('Unlock')
  await c.has('Finish restoring', 'dialog')
  await c.closeModal()
  await c.button('Account and settings')
  await c.wait('!!document.querySelector("dialog .settingsMenu")')
  assert.equal(await c.js('!!document.querySelector("dialog .presets")'), false)
  await c.closeModal()
  await c.button('Finish restoring')
  await c.click('dialog [name=retired]')
  await c.button('Resume using this profile')
  await c.wait('!document.querySelector("dialog[open]")')

  await open(c)
  assert.equal(await current(c), 'custom')
  await review(c, 'automatic')
  assert.equal(await c.js('!!document.querySelector("dialog .presetHeld")'), true)
  assert.deepEqual(await rows(c), ['mail'])
  await shots(c, 'preset-held')
  await fits(c)
  await c.button('Cancel')
  // Going through Private must not turn the recorded reason into a choice.
  await choose(c, 'private')
  await review(c, 'automatic')
  assert.deepEqual(await rows(c), ['mail', 'ice'])
  await c.click('dialog .stack > .primary')
  await becomes(c, 'custom')
  assert.deepEqual(connections(await saved(c)), {
    live: false,
    sync: 'off',
    direct: false,
    ice: true,
    confirmSaves: false,
  })
  await c.closeModal()
  assert.equal(await c.js('!!document.querySelector(".syncProblem")'), false)

  await open(c)
  await review(c, 'automatic')
  await c.button('Sync my devices')
  await c.button('Turn on sync')
  await c.has('Turn off automatic sync here', 'dialog')
  await c.closeModal()
  await open(c)
  assert.equal(await current(c), 'automatic')
  await c.clean()
})

test('a profile on a shared service is not offered a private preset', onRelay, async (t) => {
  const { open: visit } = await peopleSite(t)
  const a = await visit('Hollis')
  await open(a)
  assert.equal(await current(a), 'relay')
  assert.equal(await a.js('document.querySelectorAll("dialog .presets button").length'), 0)
  await shots(a, 'preset-relay')
  await fits(a)
  await a.clean()
})

test('the demo has no connection settings to choose', async (t) => {
  const { site } = await inboxSite(t)
  const a = await tab(site)
  await a.go('/mock/')
  await a.ready()
  await a.button('Account and settings')
  await a.wait('!!document.querySelector("dialog .settingsMenu")')
  assert.equal(await a.js('!!document.querySelector("dialog .presets")'), false)
  await a.clean()
})
