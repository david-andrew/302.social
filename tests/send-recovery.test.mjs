// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { tab, connectRelay, phrase } from './flows.mjs'
import { phone, options, setup, create, confirm, getInvite } from './invited.mjs'

async function join(site, url, name) {
  const p = await tab(site, phone)
  await create(p, url, name)
  await confirm(p)
  return p
}
async function reopen(site, previous) {
  const p = await tab(site, { ...phone, context: previous.context })
  await p.fill('password', phrase)
  await p.button('Unlock')
  await p.ready()
  return p
}
async function thread(p) {
  await p.button('Messages')
  await p.click('.openChat')
  await p.wait('!!document.querySelector("dialog textarea[name=text]")')
}

// Let the real service commit, but hold its response until the sending
// browser is closed. A cleanup callback in that tab must not be required.
async function holdReply(p) {
  await p.js(`(() => {
    const request = window.fetch
    window.fetch = async (url, options) => {
      const r = await request(url, options)
      if (new URL(url, location.href).pathname === '/v1/events' && options?.method === 'POST') {
        await r.text()
        window.accepted = r.ok
        return new Promise(() => {})
      }
      return r
    }
  })()`)
}
const count = (r, type) => [...r.net.events.values()].filter((e) => e.body.type === type).length
const text = 'document.querySelector("dialog textarea[name=text]").value'

test(
  'closing during a group send leaves one message and an empty composer after restart',
  options,
  async (t) => {
    const service = await setup(t)
    const { site } = service
    let a = await join(site, service.url, 'Ari')
    const b = await join(site, await getInvite(a), 'Blair')
    const c = await join(site, await getInvite(a), 'Casey')
    await connectRelay(a, b, service.r)
    await connectRelay(b, c, service.r)
    await a.button('Messages')
    await a.button('New group')
    await a.fill('group', 'Weekend plans')
    await a.click('.pickPerson:nth-child(1) input')
    await a.click('.pickPerson:nth-child(2) input')
    await a.button('Start conversation')
    await holdReply(a)
    await a.fill('text', 'Can you do Saturday?')
    await a.button('Send message')
    await a.wait('window.accepted')
    await a.close()
    await b.wait('!!document.querySelector("nav [data-unread]")')
    await thread(b)
    await b.has('Can you do Saturday?', '.bubbles')
    await b.close()
    await c.close()
    await service.restart()
    a = await reopen(site, a)
    await thread(a)
    await a.has('Can you do Saturday?', '.bubbles')
    assert.equal(await a.js(text), '')
    assert.equal(count(service.r, 'mail'), 1)
    await a.has('Weekend plans', 'dialog')
    await a.has('Saved by the service', '.bubbles')
    await a.click('.copyStatus summary')
    await a.has('who has read it', '.copyStatus')
    await a.snap('group-saved')
    await a.fill('text', 'Or Sunday?')
    await a.button('Send message')
    await a.has('Or Sunday?', '.bubbles')
    assert.equal(count(service.r, 'mail'), 2)
    assert.equal(await a.js('document.querySelectorAll(".copyStatus:not([hidden])").length'), 1)
    await a.clean()
  },
)

test(
  'closing during a post preserves its draft if the service never saw it',
  options,
  async (t) => {
    const service = await setup(t)
    const { site } = service
    let p = await join(site, service.url, 'Pat')
    await p.js(`(() => {
    const request = window.fetch
    window.fetch = (url, options) => {
      if (new URL(url, location.href).pathname === '/v1/events' && options?.method === 'POST') {
        window.sending = true
        return new Promise(() => {})
      }
      return request(url, options)
    }
  })()`)
    await p.button('Write a post')
    await p.fill('text', 'What should we read this weekend?')
    await p.button('Post publicly')
    await p.wait('window.sending')
    await p.close()
    p = await reopen(site, p)
    assert.equal(count(service.r, 'post'), 0)
    await p.button('Saved')
    await p.button('Drafts')
    await p.has('What should we read this weekend?', 'dialog')
    await p.button('Continue post')
    await p.button('Post publicly')
    await p.wait('!document.querySelector("dialog[open]")')
    assert.equal(count(service.r, 'post'), 1)
    await p.clean()
  },
)

test(
  'a lost letter receipt catches up after reconnecting without repeating the send',
  options,
  async (t) => {
    const service = await setup(t)
    const { site } = service
    const a = await join(site, service.url, 'Reese')
    const b = await join(site, await getInvite(a), 'Robin')
    await connectRelay(a, b, service.r)
    await a.button('Messages')
    await a.button('Message')
    await a.button('Letter')
    await a.fill('subject', 'The library')
    await a.fill('text', 'They have the book we were looking for.')
    await a.js(`(() => {
    const request = window.fetch
    window.posts = 0
    window.fetch = async (url, options) => {
      if (new URL(url, location.href).pathname !== '/v1/events') return request(url, options)
      if (options?.method === 'POST') window.posts++
      if (window.drop) throw new TypeError('Offline')
      const response = await request(url, options)
      if (options?.method === 'POST' && response.ok) {
        await response.text()
        window.drop = true
        throw new TypeError('Offline')
      }
      return response
    }
  })()`)
    await a.button('Send letter')
    await a.has('Messages paused', 'dialog')
    await a.has('check your last send', 'dialog')
    await a.snap('send-paused')
    await a.js('window.drop = false')
    await a.button('Try again')
    await a.has('The library', 'dialog .privateLetter')
    await a.has('Saved by the service', '.bubbles')
    assert.equal(await a.js(text), '')
    assert.equal(await a.js('window.posts'), 1)
    assert.equal(count(service.r, 'mail'), 1)
    await thread(b)
    await b.click('.privateLetter summary')
    await b.has('They have the book we were looking for.', '.privateLetter')
    assert.equal(await b.js('!!document.querySelector(".copyStatus")'), false)
    await b.clean()
  },
)

test(
  'a later edit in another tab survives the original message being accepted',
  options,
  async (t) => {
    const service = await setup(t)
    const { site } = service
    const a = await join(site, service.url, 'Terry')
    const b = await join(site, await getInvite(a), 'Taylor')
    await connectRelay(a, b, service.r)
    const other = await reopen(site, a)
    for (const p of [a, other]) {
      await p.button('Messages')
      await p.button('Message')
    }
    await a.js(`(() => {
    const request = window.fetch
    window.fetch = async (url, options) => {
      if (new URL(url,location.href).pathname === '/v1/events' && options?.method === 'POST')
        await new Promise(resolve => {window.releaseSend = resolve})
      return request(url, options)
    }
  })()`)
    await a.fill('text', 'Which station?')
    await a.button('Send message')
    await a.wait('!!window.releaseSend')
    await other.wait(text + '==="Which station?"')
    await other.fill('text', 'Can we take bikes?')
    await other.has('Draft saved', 'dialog')
    await a.js('window.releaseSend()')
    await a.has('Which station?', '.bubbles')
    await a.wait(text + '==="Can we take bikes?"')
    await other.has('Which station?', '.bubbles')
    assert.equal(await other.js(text), 'Can we take bikes?')
    assert.equal(count(service.r, 'mail'), 1)
    await a.close()
    await other.close()
    const restored = await reopen(site, a)
    await thread(restored)
    assert.equal(await restored.js(text), 'Can we take bikes?')
    await restored.clean()
  },
)

test(
  'a lost connection while typing saves the private draft without reopening the chat or sending it',
  options,
  async (t) => {
    const service = await setup(t)
    const { site } = service
    let a = await join(site, service.url, 'Drew')
    const b = await join(site, await getInvite(a), 'Ray')
    await connectRelay(a, b, service.r)
    await a.button('Messages')
    await a.button('Message')
    // A network change wakes the real change stream. Interrupt just that
    // request while the debounce timer for the edited text is still pending.
    await a.js(`(() => {
    const request = window.fetch
    window.fetch = async (url, init) => {
      if (new URL(url, location.href).pathname === '/v1/updates')
        throw new TypeError('Offline')
      return request(url, init)
    }
    const field = document.querySelector('dialog textarea[name=text]')
    field.value = 'Leave this line unsent'
    field.dispatchEvent(new Event('input', {bubbles:true}))
    window.dispatchEvent(new Event('online'))
  })()`)
    await a.has('Messages paused', 'dialog')
    await a.has('Draft saved on this device', 'dialog')
    assert.equal(await a.js('!!document.querySelector("dialog textarea")'), false)
    await a.snap('paused-draft')
    await a.close()
    a = await reopen(site, a)
    await thread(a)
    assert.equal(await a.js(text), 'Leave this line unsent')
    assert.equal(count(service.r, 'mail'), 0)
    await a.clean()
  },
)
