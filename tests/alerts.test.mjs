// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { tab, connectRelay, phrase } from './flows.mjs'
import { phone, options, setup, create, confirm, getInvite } from './invited.mjs'

// Run the deployed worker in an isolated event harness. Never request a
// browser permission, contact a real push provider or show a system alert.
test('fixed notification copy and click destination ignore all push data and skip sample tabs', async () => {
  const actions = []
  const handlers = {}
  const windows = []
  const scope = 'https://social.example/site/'
  const self = {
    addEventListener: (name, callback) => {
      handlers[name] = callback
    },
    clients: { matchAll: async () => windows, openWindow: (url) => actions.push(url) },
    registration: {
      scope,
      showNotification: async (title, details) =>
        actions.push([title, details.body, details.icon, details.tag]),
    },
  }
  runInNewContext(await readFile(new URL('../docs/sw.js', import.meta.url), 'utf8'), { self, URL })
  async function dispatch(type) {
    let work
    handlers[type]({
      waitUntil: async (promise) => {
        work = promise
      },
      notification: { close() {}, data: 'https://unrelated.example/' },
      get data() {
        throw Error('Push data should never be read.')
      },
    })
    await work
  }
  await dispatch('push')
  windows.push({
    url: scope + 'mock/',
    focus() {
      throw Error('Wrong client')
    },
  })
  await dispatch('notificationclick')
  windows.push({
    url: scope + 'index.html#in-progress',
    focus: async () => actions.push('focused'),
    postMessage: (value) => actions.push(value),
  })
  await dispatch('notificationclick')
  assert.deepEqual(actions, [
    ['302.social', 'New activity in Messages.', scope + 'art/icon192.png', '302-inbox'],
    scope + '#messages',
    'focused',
    '302.inbox',
  ])
})

function simulatedBrowser() {
  const calls = (globalThis.alertCalls = [])
  const permission = { permission: 'default' }
  let active = null
  const manager = {
    async getSubscription() {
      return active
    },
    async subscribe(opts) {
      calls.push([opts.userVisibleOnly, opts.applicationServerKey.length])
      if (globalThis.refuse) throw new DOMException('Denied', 'NotAllowedError')
      permission.permission = 'granted'
      active = {
        options: opts,
        endpoint: 'https://web.push.apple.com/only_a_synthetic_test_endpoint',
        async unsubscribe() {
          active = null
          calls.push('off')
          return true
        },
        toJSON() {
          throw Error('Never upload subscription keys')
        },
      }
      return active
    },
  }
  Object.defineProperty(window, 'Notification', { value: permission, configurable: true })
  Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
    value: manager,
    configurable: true,
  })
  Object.defineProperty(ServiceWorkerRegistration.prototype, 'getNotifications', {
    value: async () => [],
    configurable: true,
  })
}
async function two(t) {
  const signals = []
  const info = await setup(t, {
    pushContact: 'https://operator.example/',
    pushRequest: async (endpoint, init) => {
      signals.push({ endpoint, init })
      return { status: 201 }
    },
  })
  const { site, url, r } = info
  const a = await tab(site, phone)
  await create(a, url, 'Jess')
  await confirm(a)
  const link = await getInvite(a)
  const b = await tab(site, phone)
  await create(b, link, 'Robin')
  await confirm(b)
  await a.wait('Boolean(navigator.serviceWorker.controller)')
  await a.js('(' + simulatedBrowser.toString() + ')()')
  await connectRelay(a, b, r, { stay: true })
  await a.button('Message Robin')
  await b.button('Message Jess')
  await a.fill('text', 'Hello from the afternoon')
  await a.button('Send message')
  await b.has('Hello from the afternoon', '.bubbles')
  await a.has('Hello from the afternoon', '.bubbles')
  return { a, b, ...info, signals }
}
const clickAlert = () =>
  navigator.serviceWorker.dispatchEvent(
    new MessageEvent('message', {
      data: '302.inbox',
      source: navigator.serviceWorker.controller,
    }),
  )
test(
  'chat alerts need an explicit choice, respect an open draft and stop on this device',
  options,
  async (t) => {
    const { a, b, signals, traffic, r, site } = await two(t)
    const edits = () => traffic.filter((i) => i.path === '/v1/alerts' && i.method === 'POST')
    assert.deepEqual(await a.js('alertCalls'), [])
    await a.button('Chat alerts')
    await a.has('Turn on alerts', 'dialog')
    await a.snap('opt-in-alerts')
    assert.equal(edits().length, 0)
    assert.deepEqual(await a.js('alertCalls'), [])
    await a.js('refuse=true')
    await a.button('Turn on alerts')
    await a.has('Notifications weren’t allowed', 'dialog')
    assert.equal(edits().length, 0)
    await a.js('refuse=false')
    await a.button('Turn on alerts')
    await a.has('Selected on this device', 'dialog')
    assert.equal(r.stats().pushDevices, 1)
    assert.equal(edits().length, 1)
    assert.deepEqual(await a.js('alertCalls'), [
      [true, 65],
      [true, 65],
    ])
    await a.button('Back')
    await a.fill('text', 'An unsent idea')
    await b.fill('text', 'Try this new feature')
    await b.button('Send message')
    await a.has('Try this new feature', '.bubbles')
    assert.equal(signals.length, 1)
    assert.equal(signals[0].init.body, undefined)
    await a.js('(' + clickAlert.toString() + ')()')
    await a.has('Your current screen is still open.', 'dialog')
    assert.equal(await a.js('document.querySelector("dialog [name=text]").value'), 'An unsent idea')
    await a.wait('document.querySelector(".chatBell").getAttribute("aria-pressed")==="true"')
    await a.size(320, 640)
    await a.snap('alerts-compact')
    assert.equal(
      await a.js(
        'document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth',
      ),
      true,
    )
    await a.closeModal()
    await a.js('(' + clickAlert.toString() + ')()')
    await a.has('Messages', 'main h1')
    await a.button('Account and settings')
    await a.button('Chat alerts')
    await a.has('Turn off all alerts on this device', 'dialog')
    await a.snap('manage-alerts')
    await a.button('Turn off all alerts on this device')
    await a.button('Stop all alerts')
    await a.has('No chats selected', 'dialog')
    assert.equal(r.stats().pushDevices, 0)
    assert.equal(edits().length, 2)
    assert.equal(await a.js('alertCalls.at(-1)'), 'off')
    await a.closeModal()
    await a.send('Page.navigate', { url: site.url + '/index.html#messages' })
    await a.has('Unlock')
    assert.equal(await a.js('document.body.innerText.includes("An unsent idea")'), false)
    await a.fill('password', phrase)
    await a.button('Unlock')
    await a.has('Messages', 'main h1')
    await a.has('An unsent idea', '.threadList')
    assert.ok(edits().every((x) => !x.referer && !x.cookie))
    assert.deepEqual(site.errors, [])
  },
)
test('moving back to browser-only storage stops the active subscription', options, async (t) => {
  const { a, r } = await two(t)
  await a.button('Chat alerts')
  await a.button('Turn on alerts')
  await a.has('Selected on this device', 'dialog')
  await a.closeModal()
  await a.button('Account and settings')
  await a.button('Shared relay')
  await a.click('[name=leave]')
  await a.button('Switch to browser only')
  await a.has('Review your latest change', 'dialog')
  assert.equal(r.stats().pushDevices, 0)
  assert.equal(await a.js('alertCalls.at(-1)'), 'off')
  await a.clean()
})

test(
  'muting a participant stops delivery and unmuting does not enroll the device again',
  options,
  async (t) => {
    const { a, b, r, signals } = await two(t)
    await a.button('Chat alerts')
    await a.button('Turn on alerts')
    await a.has('Selected on this device', 'dialog')
    await a.closeModal()
    await a.button('Messages')
    await a.click('.contactList [aria-label="Open profile"]')
    await a.button('Mute posts')
    await a.has('Unmute posts', 'dialog')
    await a.wait('alertCalls.at(-1)==="off"')
    assert.equal(r.stats().pushDevices, 0)
    await a.button('Unmute posts')
    await a.has('Mute posts', 'dialog')
    await a.closeModal()
    await b.fill('text', 'Still in the chat')
    await b.button('Send message')
    await a.has('Still in the chat', '.threadList')
    assert.equal(signals.length, 0)
    await a.clean()
  },
)
