// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { choosePhoto } from './chat-media.mjs'
import { localOnly, localSite, localSockets } from './rendezvous.mjs'
test(
  'a local room establishes a real ordered WebRTC channel, releases the guest and never gets media',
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
import { tab, connect, phrase } from './flows.mjs'
import { pair, deviceMenu, secondPhrase } from './pair.mjs'
import { authenticator } from './people-site.mjs'

async function syncOn(p) {
  await deviceMenu(p)
  await p.button('Sync my devices')
  await p.has('Only your own devices connect.', 'dialog')
  await p.button('Turn on device sync')
  await p.has('Turn off device sync', 'dialog')
}

test(
  'own devices sync without accepting a friend’s live connection, including after switching modes',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await tab(site, { width: 340, height: 740 }),
      b = await tab(site),
      friend = await tab(site)
    for (const p of [a, b, friend]) await redirectLocal(p)
    await a.enroll('Rae')
    await friend.enroll('Drew')
    await connect(a, friend)
    await pair(a, b)
    await friend.button('New post')
    await friend.fill('text', 'A post over direct connections')
    await friend.button('Post publicly')
    await friend.has('A post over direct connections', 'main')
    await syncOn(a)
    await a.snap('device-sync-waiting')
    await a.click('dialog .syncFallback summary')
    await a.has('Send to Living room laptop', 'dialog')
    await a.click('dialog .syncFallback [name=ice]')
    await a.button('Save and retry')
    await a.wait('!document.querySelector("dialog .syncFallback").open')
    assert.equal(
      await a.js('document.querySelector("dialog .syncFallback [name=ice]").checked'),
      true,
    )
    await turnOn(friend)
    await syncOn(b)
    await a.has('Private update received', 'dialog')
    await b.has('Private update received', 'dialog')
    await a.snap('device-sync-connected')
    await a.closeModal()
    await b.closeModal()
    assert.doesNotMatch(
      await a.js('document.querySelector("main").innerText'),
      /My devices connected|Waiting for my other device/,
    )
    assert.ok(await a.js('document.documentElement.scrollWidth<=window.innerWidth'))
    await a.snap('device-only-status')
    await a.button('Write a post')
    await a.fill('text', 'A post on both devices')
    await a.button('Post publicly')
    await b.has('A post on both devices', 'main')
    await b.button('Bookmark')
    await a.button('Saved')
    await a.has('A post on both devices', 'main')
    await a.button('Home')
    for (const p of [a, friend])
      assert.equal(await p.js('!!document.querySelector("main .catchUp small")'), false)
    assert.equal(
      await a.js('document.body.innerText.includes("A post over direct connections")'),
      false,
    )
    assert.equal(
      await friend.js('document.body.innerText.includes("A post on both devices")'),
      false,
    )
    await a.button('Account and settings')
    await a.button('Calls and direct connections')
    await a.has('Turn on direct connections', 'dialog')
    assert.equal(await a.js('document.querySelector("[name=devices]").checked'), true)
    await a.click('[name=accept]')
    await a.button('Turn on direct connections')
    await a.has('Private sync with your devices is on.', 'dialog')
    await a.closeModal()
    // Incoming posts wait until the reader chooses to see them.
    for (const p of [a, friend]) {
      await p.has('1 new', 'main .catchUp')
      await p.button('Home')
    }
    await a.has('A post over direct connections', 'main')
    await friend.has('A post on both devices', 'main')
    await turnOff(a)
    await deviceMenu(a)
    await a.button('Sync my devices')
    await a.has('Private update received', 'dialog')
    await a.snap('device-sync-return')
    await a.button('Turn off device sync')
    await a.has('Turn on device sync', 'dialog')
    await a.closeModal()
    assert.equal(await a.js('!!document.querySelector(".deviceSummary")'), false)
    await deviceMenu(b)
    await b.button('Sync my devices')
    await b.has('Waiting for your other device', 'dialog')
    await b.button('Turn off device sync')
    for (const p of [a, b, friend]) await p.clean()
  },
)

test(
  'private sync shows a new sign-in method on the original and delivers a lock without a group service',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await tab(site, { width: 340, height: 740 }),
      b = await tab(site, { width: 340, height: 740 })
    for (const p of [a, b]) {
      await redirectLocal(p)
      await p.go(site.url.replace('127.0.0.1', 'localhost'))
    }
    await a.enroll('Rae')
    await pair(a, b)
    for (const p of [a, b]) {
      await deviceMenu(p)
      assert.doesNotMatch(
        await p.js('document.querySelector("main").innerText'),
        /Exchange updates/,
      )
      await p.button('Sync my devices')
      await p.has('Only your own devices connect.', 'dialog')
      assert.equal(await p.js('!!document.querySelector(".deviceSummary")'), false)
      await p.button('Turn on device sync')
      await p.has('Turn off device sync', 'dialog')
    }
    await a.has('Private update received', 'dialog')
    await a.closeModal()
    await b.closeModal()
    await deviceMenu(a)
    await a.click('.deviceItem:nth-child(2) .secondary')
    await a.has('No quick unlock methods set up', 'dialog')
    await authenticator(b)
    await b.button('Account and settings')
    await b.button('Remember this device')
    await b.fill('methodName', 'Kitchen screen')
    await b.fill('currentPassword', secondPhrase)
    await b.button('Remember this device')
    await b.has('Device remembered', 'dialog')
    await a.has('Kitchen screen', 'dialog')
    await a.button('Request a lock')
    await a.fill('currentPassword', phrase)
    await a.button('Request a lock')
    await a.has('Lock requested', 'dialog')
    await b.has('Your original device asked to lock this one', '.gate')
    assert.equal(
      await b.js('document.body.innerText.includes("Unlock with Kitchen screen")'),
      false,
    )
    await a.clean()
    await b.clean()
  },
)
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
    assert.equal(await a.js('testRooms.length'), 0)
    await connect(a, b)
    await a.button('New post')
    await a.fill('text', 'Before direct connections')
    await a.button('Post publicly')
    await a.has('Before direct connections', 'main')
    // Linking opens a temporary meeting. It must close on both devices
    // without starting ongoing sync.
    for (const p of [a, b]) {
      await p.wait('testRooms.every(ws=>ws.readyState===WebSocket.CLOSED)')
      assert.ok(
        await p.js(
          'testRooms.every(ws=>!ws.roomType || /^(host|join) llap-meet$/.test(ws.roomType))',
        ),
      )
    }
    await turnOn(a)
    await turnOn(b)
    await connected(a)
    await connected(b)
    assert.ok(await a.js("testRooms.some(ws=>ws.roomType==='host llap-v1')"))
    await b.has('Before direct connections', 'main')
    await a.button('Messages')
    await a.button('Message')
    await a.has('Connected now', 'dialog')
    await a.has('Online', 'dialog h2')
    await a.button('Connected now')
    await a.has('Calls and direct connections', 'dialog h2')
    await a.button('Back')
    await a.has('Connected now', '.chatPresence')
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
    await b.button('Calls and direct connections')
    assert.equal(await b.js('document.querySelector("[name=confirmSaves]").checked'), false)
    await b.click('[name=confirmSaves]')
    await b.has('Save confirmations on')
    await b.snap('live-panel')
    await b.closeModal()
    await a.fill('text', 'I can bring a picnic.')
    await a.button('Send message')
    // The receiving profile hasn't opened the second message.
    await a.has('Delivered', '.copyStatus.confirmed')
    await a.click('.copyStatus.confirmed summary')
    await a.has('Delivered to Bianca', '.copyStatus.confirmed')
    assert.equal(await a.js('document.querySelectorAll(".copyStatus.confirmed").length'), 1)
    await a.size(375, 812)
    await a.snap('copy-confirmed')
    await b.button('Account and settings')
    await b.button('Calls and direct connections')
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
    await deviceMenu(b)
    await b.button('Sync my devices')
    await b.button('Turn off device sync')
    await b.has('Turn on device sync', 'dialog')
    await b.closeModal()
    await connected(b)
    await deviceMenu(a)
    await a.button('Sync my devices')
    await a.has('Turn on device sync there too.', 'dialog')
    await b.button('Home')
    await b.button('Bookmark')
    await a.has('No saved posts yet', 'main')
    await deviceMenu(b)
    await b.button('Sync my devices')
    await b.button('Turn on device sync')
    await a.has('Private update received', 'dialog')
    await a.has('Please bring', 'main')
    await b.has('Private update received', 'dialog')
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
      await p.button('Calls and direct connections')
      await p.click('dialog .directOptions summary')
      await p.click('[name=confirmSaves]')
      await p.click('[name=accept]')
      await p.button('Turn on direct connections')
      await p.wait('document.querySelector("dialog .notice")?.innerText.includes("On ·")', 12000)
      await p.closeModal()
      await connected(p)
    }
    await connected(a, '2 devices connected')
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
    await a.has('Delivered', '.copyStatus.confirmed')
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
    assert.equal(await a.js('document.querySelectorAll(".copyStatus:not([hidden])").length'), 0)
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
    await b.button('Calls and direct connections')
    await b.click('dialog .directOptions summary')
    await b.click('[name=confirmSaves]')
    await b.click('[name=accept]')
    await b.button('Turn on direct connections')
    await b.wait('document.querySelector("dialog .notice")?.innerText.includes("On ·")', 12000)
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
    await b.button('Calls and direct connections')
    assert.equal(await b.js('document.querySelector("[name=confirmSaves]").checked'), false)
    await b.click('dialog .directOptions summary')
    await b.click('[name=confirmSaves]')
    await b.click('[name=accept]')
    await b.button('Turn on direct connections')
    await a.has('Delivered', '.copyStatus.confirmed')
    await b.closeModal()
    await b.button('Messages')
    await b.button('Message')
    await b.has('Please leave a copy at the library.', 'dialog')
    assert.equal(await b.js('document.querySelectorAll(".messageLine").length'), 1)
    await b.clean()
    await a.clean()
  },
)

test(
  'a friend can pick up a larger photo later through a direct connection',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await tab(site),
      b = await tab(site)
    for (const p of [a, b]) await redirectLocal(p)
    await a.enroll('Pine')
    await b.enroll('Hazel')
    for (let i = 0; i < 5; i++) {
      await a.button('New post')
      await a.fill('text', 'Garden path ' + i)
      await choosePhoto(a)
      await a.wait('document.querySelector("dialog img.preview")?.naturalWidth>0')
      await a.button('Post publicly')
      await a.has('Garden path ' + i, 'main')
    }
    const image = 'document.querySelector("main .picture img")?.src'
    const expected = await a.js(image)
    assert.ok(expected.length > 65000)
    // Closing an optional transfer must leave the link and preview usable.
    await b.js(`(()=>{
      const pc = RTCPeerConnection.prototype
      const create = pc.createDataChannel
      window.cancelledFile = false
      pc.createDataChannel=function(...args) {
        const channel=create.apply(this,args)
        if(args[0]==='llap-public/1'){
          window.cancelledFile=true
          channel.close()
          pc.createDataChannel=create
        }
        return channel
      }
    })()`)
    await connect(a, b)
    assert.ok(await b.js('cancelledFile'))
    await b.wait(image + '.length<32000')
    await turnOn(a)
    await turnOn(b)
    await connected(a)
    await connected(b)
    await b.has('Garden path', 'main')
    await b.wait(image + '.length===' + expected.length)
    assert.ok((await b.js(image)) === expected)
    const pictures = '[...document.querySelectorAll("main .picture img")]'
    await b.wait(pictures + '.filter(img=>img.src.length>65000).length===4')
    await b.js(pictures + '.find(img=>img.src.length<65000).click()')
    await b.button('Load larger photo')
    await b.wait('document.querySelector("dialog img.largePhoto")?.src.length===' + expected.length)
    await b.closeModal()
    await a.clean()
    await b.clean()
  },
)
