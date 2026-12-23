// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { serve } from '../server.mjs'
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
async function two(t, pages) {
  const signals = []
  const info = await setup(
    t,
    {
      pushContact: 'https://operator.example/',
      pushRequest: async (endpoint, init) => {
        signals.push({ endpoint, init })
        return { status: 201 }
      },
    },
    pages,
  )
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

test(
  'an alert after a service restart opens the updated app with group replies and the private draft intact',
  options,
  async (t) => {
    const worker = await readFile(new URL('../docs/sw.js', import.meta.url), 'utf8')
    let version = '302-shell-10003'
    const service = await two(t, (req, res) => {
      if (req.url !== '/sw.js') return serve(req, res)
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' })
      res.end(worker.replace(/302-shell-\d+/, version))
    })
    const { site, a, b, signals } = service
    await a.closeModal()
    await b.closeModal()
    const third = await tab(site, phone)
    await create(third, await getInvite(a), 'Casey')
    await confirm(third)
    await connectRelay(b, third, service.r)
    await b.button('Messages')
    await b.button('New group')
    await b.fill('group', 'Book exchange')
    await b.click('.pickPerson:nth-child(1) input')
    await b.click('.pickPerson:nth-child(2) input')
    await b.button('Start conversation')
    await b.fill('text', 'Monday or Friday?')
    await b.button('Send message')
    await b.has('Saved by the service', '.bubbles')
    await a.wait('!!document.querySelector("nav [data-unread]")')
    await a.button('Messages')
    await a.click('.openChat:has(.groupFace)')
    await a.has('Monday or Friday?', '.bubbles')
    await a.button('Chat alerts')
    await a.button('Turn on alerts')
    await a.has('Selected on this device', 'dialog')
    await a.button('Back')
    await a.fill('text', 'I still need to check')
    await a.has('Draft saved', 'dialog')
    await a.wait('!document.querySelector("nav [data-unread]")')
    version = '302-shell-10004'
    await a.js('window.initialWorker=navigator.serviceWorker.controller;true')
    await a.js('navigator.serviceWorker.ready.then(reg=>reg.update()).then(()=>true)')
    await a.wait(
      'navigator.serviceWorker.controller !== initialWorker && navigator.serviceWorker.controller?.state==="activated"',
    )
    assert.equal(
      await a.js('document.querySelector("dialog [name=text]").value'),
      'I still need to check',
    )
    await a.close()
    await b.close()
    await third.close()
    await service.restart()
    const sender = await tab(site, { ...phone, context: third.context })
    await sender.fill('password', phrase)
    await sender.button('Unlock')
    await sender.ready()
    await sender.button('Messages')
    await sender.click('.openChat:has(.groupFace)')
    await sender.has('Monday or Friday?', '.bubbles')
    await sender.fill('text', 'Friday works for me')
    await sender.button('Send message')
    await sender.has('Saved by the service', '.bubbles')
    assert.equal(signals.length, 1)
    assert.equal(signals[0].init.body, undefined)
    await sender.close()
    // Use the worker's generic destination. No notification goes to the OS.
    const back = await tab(site, { ...phone, context: a.context })
    await back.wait('caches.keys().then(keys=>keys.some(key=>key.startsWith("302-shell-10004@")))')
    await back.send('Page.navigate', { url: site.url + '/index.html#messages' })
    await back.has('Welcome back')
    assert.equal(await back.js('location.hash'), '')
    assert.doesNotMatch(
      await back.js('document.body.innerText'),
      /Friday|Book exchange|I still need/,
    )
    await back.fill('password', phrase)
    await back.button('Unlock')
    await back.has('Messages', 'main h1')
    await back.has('I still need to check', '.threadList')
    await back.wait(
      'document.querySelector(".openChat:has(.groupFace) .unreadCount")?.textContent==="1"',
    )
    await back.snap('return-after-upgrade')
    await back.click('.openChat:has(.groupFace)')
    await back.has('Friday works for me', '.bubbles')
    assert.equal(
      await back.js('document.querySelector("dialog [name=text]").value'),
      'I still need to check',
    )
    assert.equal(await back.js('document.querySelectorAll(".messageLine").length'), 2)
    await back.wait('!document.querySelector("nav [data-unread]")')
    await back.clean()
  },
)
