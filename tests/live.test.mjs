// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { localOnly, localSite, localSockets } from './rendezvous.mjs'
test(
  'a Sloppy room establishes a real ordered WebRTC channel, releases the guest and never gets media',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const p = await site.page({ path: '/test' })
    await p.js('(' + localSockets.toString() + ')()')
    const result = await p.js(
      '(' +
        async function () {
          const { listen, dial } = await import('/protocol/rendezvous.js')
          const { freshNonce } = await import('/protocol/live.js')
          const { example } = await import('/app/demo.js')
          const { net, keys } = await example()
          const [a, b] = keys
          const url = 'ws://' + location.host + '/match'
          return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('Timed out during setup')), 10000)
            let one, two
            const abort = new AbortController()
            const done = () => {
              clearTimeout(timer)
              const value = {
                reply: two.reply,
                frames: frameSizes,
                tracks: one.pc.getSenders().filter((s) => s.track).length,
                transceivers: two.pc.getTransceivers().map((t) => t.currentDirection),
              }
              abort.abort()
              one.pc.close()
              two.pc.close()
              resolve(value)
            }
            const failed = (why) => {
              if (why) reject(Error(why))
            }
            const options = {
              signal: abort.signal,
              url,
              iceServers: [],
              allow: () => true,
              ended: failed,
              failed,
            }
            listen(net, a, freshNonce(), {
              ...options,
              opened(c) {
                one = c
                c.channel.onmessage = (e) => c.channel.send('got ' + e.data)
              },
              ready() {
                dial(net, b, a.id, {
                  ...options,
                  opened(c) {
                    two = c
                    c.channel.onmessage = (e) => {
                      two.reply = e.data
                      done()
                    }
                    c.channel.send('hello')
                  },
                }).catch(reject)
              },
            }).catch(reject)
          })
        }.toString() +
        ')()',
    )
    assert.equal(result.reply, 'got hello')
    assert.ok(result.frames.length > 8)
    assert.ok(Math.max(...result.frames) < 4096)
    assert.equal(result.tracks, 0)
    assert.deepEqual(result.transceivers, ['sendrecv', 'sendrecv'])
    assert.deepEqual(site.errors, [])
  },
)

import { redirectLocal, turnOn, turnOff, connected } from './rendezvous.mjs'
import { tab, connect } from './flows.mjs'
import { pair } from './pair.mjs'
test(
  'two real profiles catch up from unequal logs, share posts and messages, then switch off',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await tab(site),
      b = await tab(site)
    await redirectLocal(a)
    await redirectLocal(b)
    await a.enroll('Ali')
    await b.enroll('Bianca')
    await connect(a, b)
    await a.button('New post')
    await a.fill('text', 'Before live sharing')
    await a.button('Post publicly')
    await a.has('Before live sharing', 'main')
    assert.equal(await a.js('typeof frameSizes'), 'undefined')
    await turnOn(a)
    await turnOn(b)
    await connected(a)
    await connected(b)
    await b.has('Before live sharing', 'main')
    await a.button('Messages')
    await a.button('Message')
    await a.has('Connected now', 'dialog')
    await a.fill('text', 'Can we meet in the park?')
    await a.button('Send message')
    await b.button('Messages')
    await b.button('Message')
    await b.has('Can we meet in the park?', 'dialog')
    await a.has('Saved here', '.copyStatus')
    assert.equal(await a.js('document.querySelectorAll(".copyStatus.confirmed").length'), 0)
    await b.snap('live-chat')
    await b.closeModal()
    await b.button('Account and settings')
    await b.button('Live sharing')
    assert.equal(await b.js('document.querySelector("[name=confirmSaves]").checked'), false)
    await b.click('[name=confirmSaves]')
    await b.has('Save confirmations on')
    await b.snap('live-panel')
    await b.closeModal()
    await a.fill('text', 'I can bring a picnic.')
    await a.button('Send message')
    // The receiving profile hasn't opened the second message.
    await a.has('Copy confirmed', 'dialog')
    await a.click('.copyStatus.confirmed summary')
    await a.has('saving a copy for Bianca', 'dialog')
    assert.equal(await a.js('document.querySelectorAll(".copyStatus.confirmed").length'), 1)
    await a.size(375, 812)
    await a.snap('copy-confirmed')
    await b.button('Account and settings')
    await b.button('Live sharing')
    await b.click('[name=confirmSaves]')
    await b.has('Save confirmations off')
    await b.closeModal()
    await a.fill('text', 'See you on Sunday.')
    await a.button('Send message')
    await b.button('Messages')
    await b.button('Message')
    await b.has('See you on Sunday.', 'dialog')
    assert.equal(await a.js('document.querySelectorAll(".copyStatus.confirmed").length'), 1)
    await b.closeModal()
    await turnOff(b)
    await a.has('No direct connection', 'dialog')
    await a.clean()
    await b.clean()
  },
)
test(
  'two linked devices can also opt into private preference sync over WebRTC',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await tab(site),
      b = await tab(site)
    await redirectLocal(a)
    await redirectLocal(b)
    await a.enroll('Alex')
    await pair(a, b)
    await turnOn(a, true)
    await turnOn(b, true)
    await connected(a)
    await connected(b)
    await a.button('New post')
    await a.fill('text', 'Please bring this to my other device.')
    await a.button('Post publicly')
    await b.has('Please bring', 'main')
    await b.button('Bookmark')
    await a.button('Saved')
    await a.has('Please bring', 'main')
    await a.button('Remove bookmark')
    await b.button('Saved')
    await b.has('No saved posts yet', 'main')
    await a.clean()
    await b.clean()
  },
)

test(
  'a group can receive separate confirmations for one live letter before anyone opens it',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await tab(site),
      b = await tab(site),
      c = await tab(site)
    for (const [p, name] of [
      [a, 'Ari'],
      [b, 'Belle'],
      [c, 'Cory'],
    ]) {
      await redirectLocal(p)
      await p.enroll(name)
    }
    await connect(a, b)
    await connect(a, c)
    await turnOn(a)
    for (const p of [b, c]) {
      await p.button('Account and settings')
      await p.button('Live sharing')
      await p.click('[name=confirmSaves]')
      await p.click('[name=accept]')
      await p.button('Turn on live sharing')
      await p.wait('document.querySelector("dialog .notice")?.innerText.includes("Live ·")', 12000)
      await p.closeModal()
      await connected(p)
    }
    await a.wait(
      'document.querySelector(".liveSummary")?.textContent.includes("2 devices connected")',
      12000,
    )
    await a.button('Messages')
    await a.button('New group')
    await a.fill('group', 'Dawn walk')
    await a.click('.pickPerson:nth-child(1) input')
    await a.click('.pickPerson:nth-child(2) input')
    await a.button('Start conversation')
    await a.has('Connected now', 'dialog')
    await a.button('Letter')
    await a.fill('subject', 'What to pack')
    await a.fill('text', 'A sketchbook and a thermos.')
    await a.button('Send letter')
    await a.has('2 of 2 confirmed', 'dialog')
    await a.click('.copyStatus.confirmed summary')
    await a.has('Belle', '.copyStatus')
    await a.has('Cory', '.copyStatus')
    await a.snap('group-receipt')
    assert.equal(await a.js('document.querySelectorAll(".privateLetter[open]").length'), 0)
    await a.closeModal()
    await turnOff(a)
    await a.button('Messages')
    await a.click('.openChat:has(.groupFace)')
    await a.has('What to pack', 'dialog')
    assert.equal(await a.js('document.querySelectorAll(".copyStatus").length'), 0)
    for (const p of [a, b, c]) await p.clean()
  },
)

test(
  'an aborted save never confirms delivery and a later live exchange can recover',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await tab(site),
      b = await tab(site)
    await redirectLocal(a)
    await redirectLocal(b)
    await a.enroll('Abel')
    await b.enroll('Bran')
    await connect(a, b)
    await turnOn(a)
    await b.button('Account and settings')
    await b.button('Live sharing')
    await b.click('[name=confirmSaves]')
    await b.click('[name=accept]')
    await b.button('Turn on live sharing')
    await b.wait('document.querySelector("dialog .notice")?.innerText.includes("Live ·")', 12000)
    await b.closeModal()
    await connected(b)
    await a.button('Messages')
    await a.button('Message')
    await a.has('Connected now', 'dialog')
    await b.js(
      '(' +
        function () {
          const put = IDBObjectStore.prototype.put
          IDBObjectStore.prototype.put = function (...args) {
            IDBObjectStore.prototype.put = put
            const request = put.apply(this, args)
            this.transaction.abort()
            globalThis.didAbort = true
            return request
          }
        }.toString() +
        ')()',
    )
    await a.fill('text', 'Please leave a copy at the library.')
    await a.button('Send message')
    await b.wait('globalThis.didAbort')
    await a.has('No direct connection', 'dialog')
    await a.has('Saved here', '.copyStatus')
    assert.equal(await a.js('document.querySelectorAll(".copyStatus.confirmed").length'), 0)
    await turnOff(b)
    await b.button('Account and settings')
    await b.button('Live sharing')
    assert.equal(await b.js('document.querySelector("[name=confirmSaves]").checked'), false)
    await b.click('[name=confirmSaves]')
    await b.click('[name=accept]')
    await b.button('Turn on live sharing')
    await a.has('Copy confirmed', 'dialog')
    await b.closeModal()
    await b.button('Messages')
    await b.button('Message')
    await b.has('Please leave a copy at the library.', 'dialog')
    assert.equal(await b.js('document.querySelectorAll(".messageLine").length'), 1)
    await b.clean()
    await a.clean()
  },
)
