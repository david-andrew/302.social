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
    await a.button('Post')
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
    await b.snap('live-chat')
    await b.closeModal()
    await b.button('Account and settings')
    await b.button('Live sharing')
    await b.snap('live-panel')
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
    await a.button('Post')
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
