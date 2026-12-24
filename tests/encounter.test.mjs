// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { tab, scanFrom, phrase } from './flows.mjs'
import { pair, privateSync, deviceMenu, secondPhrase } from './pair.mjs'
import { localOnly, localSite, redirectLocal } from './rendezvous.mjs'

async function setup(t) {
  const site = await localSite(t)
  const a = await tab(site),
    b = await tab(site)
  for (const [p, name] of [
    [a, 'Ari'],
    [b, 'Blair'],
  ]) {
    await p.enroll(name)
    await redirectLocal(p)
    await p.js(
      '(' +
        function () {
          const RTC = window.RTCPeerConnection
          window.connections = []
          window.packets = []
          window.RTCPeerConnection = class extends RTC {
            constructor(...args) {
              super(...args)
              connections.push(this)
            }
            createDataChannel(...args) {
              const channel = super.createDataChannel(...args)
              const original = channel.send.bind(channel)
              channel.send = (value) => {
                if (typeof value === 'string' && value.startsWith('{')) {
                  const header = JSON.parse(value)
                  packets.push(header.type)
                }
                original(value)
              }
              return channel
            }
          }
        }.toString() +
        ')()',
    )
  }
  return { site, a, b }
}
async function start(p) {
  await p.button('Link up')
  await p.wait('!!document.querySelector("[name=stun]")')
  await p.has('One of you shows a code', 'dialog')
  await p.has('Google sees my IP address', 'dialog')
  assert.doesNotMatch(
    await p.js('document.querySelector("dialog").innerText'),
    /eight words|STUN|one-scan/,
  )
  assert.ok(!(await p.js('document.querySelector("dialog canvas,dialog video")!==null')))
  await p.button('Show or scan a code')
  await p.wait('document.querySelector("[name=invitation]")?.value', 12000)
  return p.js('document.querySelector("[name=invitation]").value')
}
async function paste(p, code) {
  await p.js('document.querySelector("dialog details").open=true')
  await p.fill('invite', code)
  await p.button('Connect screens')
}
async function words(p) {
  await p.wait('document.querySelectorAll("dialog .wordList b").length===8', 15000)
  return p.js('[...document.querySelectorAll("dialog .wordList b")].map(b=>b.textContent)')
}
const confirm = (p) => p.button('Words match · Link and share')
const linked = (p) =>
  p.wait('document.querySelector("dialog")?.innerText.includes("Both screens confirmed")', 14000)
async function released(p) {
  await p.wait('connections.every(c=>c.signalingState==="closed")')
  assert.ok(await p.js('connections.every(c=>c.getTransceivers().length===0)'))
  await p.clean()
}

test(
  'one camera scans the real invitation and both people approve before exchanging history',
  localOnly,
  async (t) => {
    const { a, b } = await setup(t)
    await a.button('New post')
    // The original history cannot fit in a single offline QR.
    const detail = await a.js(
      'Array.from(crypto.getRandomValues(new Uint8Array(3600)),n=>String.fromCharCode(65+n%26)).join("")',
    )
    await a.fill('text', 'Pine trees beside the old depot. ' + detail)
    await a.button('Post publicly')
    await a.has('Pine trees', 'main')
    await a.size(375, 820)
    await start(a)
    await a.has('Your friend can still scan', 'dialog')
    await a.snap('one-scan')
    await scanFrom(b, a, '.meetingCodes canvas')
    await start(b)
    assert.deepEqual(await words(a), await words(b))
    await b.wait('videoTracks.every(t=>t.readyState==="ended")')
    assert.deepEqual(await a.js('packets'), [])
    await b.snap('one-scan-compare')
    await confirm(b)
    await a.has('Blair confirmed', 'dialog')
    await a.snap('one-scan-half')
    assert.deepEqual(await b.js('packets'), ['accept'])
    assert.deepEqual(await a.js('packets'), [])
    assert.ok(!(await b.js('document.body.innerText.includes("Pine trees")')))
    await confirm(a)
    await linked(a)
    await linked(b)
    await a.snap('one-scan-complete')
    for (const p of [a, b]) {
      assert.deepEqual(await p.js('packets'), ['accept', 'history', 'meet', 'saved'])
      assert.ok(await p.js('Math.max(...window.frameSizes)<4096'))
      await p.button('Done')
      await released(p)
    }
    await b.has('Pine trees', 'main')
    assert.ok(
      await b.js(
        'document.querySelector("main").innerText.includes(' + JSON.stringify(detail) + ')',
      ),
    )
    await b.button('Messages')
    await b.button('Message')
    await b.has('Ari', 'dialog')
    await b.size(320, 465)
    await b.has('Set up direct connections', '.chatStart')
    await b.wait('!!document.querySelector("dialog[data-compact] .chatSettings[hidden]")')
    assert.ok(
      await b.js(`(()=>{
      const r = document.querySelector('.chatStart button').getBoundingClientRect()
      return r.height >= 44 && r.top >= 0 && r.bottom <= innerHeight
    })()`),
    )
    await b.snap('first-chat-compact')
    await b.fill('text', 'A draft before connecting')
    await b.button('Set up direct connections')
    await b.has('who messaged whom', 'dialog')
    await b.button('Back')
    assert.equal(
      await b.js('document.querySelector("[name=text]").value'),
      'A draft before connecting',
    )
    await b.has('Save to chat', 'dialog')
    await b.button('Set up direct connections')
    await b.click('[name=accept]')
    await b.button('Turn on direct connections')
    await b.has('Send message', '.chatPane')
    assert.equal(
      await b.js('document.querySelector("[name=text]").value'),
      'A draft before connecting',
    )
    assert.equal(await b.js('document.querySelectorAll(".messageLine").length'), 0)
  },
)

test(
  'meeting partners can opt in together, exchange a greeting and catch up after a break',
  localOnly,
  async (t) => {
    const { a, b } = await setup(t)
    const one = await start(a)
    await start(b)
    await paste(b, one)
    assert.deepEqual(await words(a), await words(b))
    await Promise.all([confirm(a), confirm(b)])
    await linked(a)
    await linked(b)
    await a.size(375, 812)
    await a.snap('meeting-ready')
    for (const p of [a, b]) {
      await p.button('Set up direct connections')
      await p.has('Turn on direct connections', 'dialog')
      await p.has('who messaged whom', 'dialog')
      await p.has('see your IP address', 'dialog')
      assert.ok(!(await p.js('document.querySelector("[name=accept]").checked')))
      await p.click('[name=ice]')
      await p.click('[name=accept]')
      await p.button('Turn on direct connections')
      if (p === a) await a.has('Waiting for Blair', 'dialog')
    }
    for (const [p, name] of [
      [a, 'Blair'],
      [b, 'Ari'],
    ]) {
      await p.wait(
        'document.querySelector("dialog")?.innerText.includes("Connected to ' + name + '")',
        15000,
      )
      if (p === a) await a.snap('meeting-live')
      await p.button('Message ' + name)
      await p.has('Connected now', 'dialog')
    }
    const send = async (p, text) => {
      await p.fill('text', text)
      await p.button('Send message')
      await p.has(text, '.bubbles')
    }
    const unlock = async (p) => {
      await p.go()
      await p.fill('password', phrase)
      await p.button('Unlock')
      await p.ready()
    }
    await send(a, 'We just met.')
    await b.has('We just met.', '.bubbles')
    await send(b, 'Hello back!')
    await a.has('Hello back!', '.bubbles')
    await b.go('/test')
    await a.wait(
      'document.querySelector(".chatPresence")?.innerText.includes("No direct connection")',
      15000,
    )
    await send(a, 'Did the link work again?')
    await a.wait(
      'document.querySelector(".messageLine:last-child .copyStatus")?.innerText.includes("Saved here")',
    )
    await a.go('/test')
    await unlock(b)
    await b.button('Messages')
    await b.click('.openChat')
    await b.has('Hello back!', '.bubbles')
    assert.ok(
      !(await b.js('document.querySelector(".bubbles").innerText.includes("Did the link")')),
    )
    await unlock(a)
    await b.wait(
      'document.querySelector(".bubbles")?.innerText.includes("Did the link work again?")',
      20000,
    )
    await a.clean()
    await b.clean()
  },
)

test(
  'simultaneous invitation scans converge on a single data channel and one set of releases',
  localOnly,
  async (t) => {
    const { a, b } = await setup(t)
    const one = await start(a),
      two = await start(b)
    await Promise.all([paste(a, two), paste(b, one)])
    assert.deepEqual(await words(a), await words(b))
    await Promise.all([confirm(a), confirm(b)])
    await linked(a)
    await linked(b)
    for (const p of [a, b]) {
      assert.deepEqual(await p.js('packets'), ['accept', 'history', 'meet', 'saved'])
      await p.closeModal()
      await released(p)
    }
  },
)

test(
  'leaving after one confirmation releases the temporary connection and gives no path',
  localOnly,
  async (t) => {
    const { a, b } = await setup(t)
    const one = await start(a)
    await start(b)
    await paste(b, one)
    await words(a)
    await confirm(a)
    await b.has('Ari confirmed', 'dialog')
    await b.button('Something doesn’t match')
    await a.has('Meeting stopped', 'dialog')
    await a.closeModal()
    for (const p of [a, b]) {
      await released(p)
      assert.ok(!(await p.js('packets.includes("history")')))
      await p.button('Messages')
      await p.has('No conversations yet', 'main')
    }
  },
)

async function phoneLink(p) {
  return p.js(
    '(' +
      async function () {
        await import('/vendor/jsQR.js')
        const code = document.querySelector('.meetingCodes canvas')
        const { width, height } = code
        return globalThis.jsQR(
          code.getContext('2d').getImageData(0, 0, width, height).data,
          width,
          height,
        ).data
      }.toString() +
      ')()',
  )
}

async function fromCamera(p, url) {
  await p.go('/test')
  await redirectLocal(p)
  await p.send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      'window.dials=0;window.media=0;window.WebSocket=class extends window.WebSocket {constructor(...args) { super(...args); window.dials++ }}; navigator.mediaDevices.getUserMedia=async()=>{window.media++;throw new DOMException("Camera unavailable","NotFoundError")}',
  })
  await p.send('Page.navigate', { url })
  await p.has('Meet Ari in person?', '.incomingMeeting')
  assert.deepEqual(await p.js('[location.hash,location.search,window.dials,window.media]'), [
    '',
    '',
    0,
    0,
  ])
}

test(
  'a linked phone shows a scannable meeting code, chats as its owner and syncs the link back',
  localOnly,
  async (t) => {
    const { site, a, b } = await setup(t)
    const phone = await tab(site, { width: 360, height: 740 })
    await pair(a, phone)
    await redirectLocal(phone)
    const raw = await start(phone)
    assert.ok(raw.startsWith('llap:meet:2:'))
    const link = await phoneLink(phone)
    assert.equal(link, site.url + '/#' + raw)
    await phone.snap('linked-phone-code')
    await scanFrom(b, phone, '.meetingCodes canvas')
    await start(b)
    assert.deepEqual(await words(b), await words(phone))
    await phone.has('Are you with Blair?', 'dialog')
    await b.has('Are you with Ari?', 'dialog')
    await confirm(phone)
    await b.has('Ari confirmed', 'dialog')
    assert.equal(await b.js('packets.includes("history")'), false)
    await confirm(b)
    await linked(phone)
    await linked(b)
    await phone.button('Message Blair')
    await b.button('Message Ari')
    await phone.fill('text', 'From the phone')
    await phone.button('Save to chat')
    await phone.has('From the phone', '.bubbles')
    await phone.closeModal()
    await b.closeModal()
    await privateSync(phone, a)
    await a.button('Messages')
    await a.has('Blair', 'main')
    await a.click('.openChat')
    await a.has('From the phone', '.bubbles')
    for (const p of [phone, a, b]) {
      if (p !== a) assert.ok(await p.js('Math.max(...frameSizes) < 4096'))
      await p.clean()
    }
  },
)

test('two linked phones meet from a camera URL and decline self links', localOnly, async (t) => {
  const { site, a, b } = await setup(t)
  const first = await tab(site),
    second = await tab(site)
  await pair(a, first)
  await pair(b, second)
  await redirectLocal(first)
  await start(first)
  const link = await phoneLink(first)
  await a.button('Link up')
  await a.button('Show or scan a code')
  await a.wait('!!document.querySelector(".meetingCodes")')
  await paste(a, link)
  await a.has('That’s your own profile', '.toast.problem')
  await a.click('.toast.problem')
  await a.closeModal()
  await fromCamera(second, link)
  await second.fill('password', secondPhrase)
  await second.button('Unlock')
  await second.has('Meet Ari?', 'dialog')
  assert.equal(await second.js('window.dials'), 0)
  await second.button('Connect screens')
  assert.deepEqual(await words(first), await words(second))
  await Promise.all([confirm(first), confirm(second)])
  for (const p of [first, second]) {
    await linked(p)
    await p.button('Done')
    await p.button('My network')
    await p.has(p === first ? 'Blair' : 'Ari', '.peopleList')
    await p.clean()
  }
})
test(
  'a first meeting opens from a camera URL through sign-up and still needs two approvals',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await tab(site),
      b = await tab(site, { width: 360, height: 820 })
    await a.enroll('Ari')
    await redirectLocal(a)
    const raw = await start(a)
    const link = await phoneLink(a)
    assert.equal(link, site.url + '/#' + raw)
    await fromCamera(b, link)
    await b.has('Accounts are for people only', '.pitchCopy')
    await b.has('keep bots out', '.pitchCopy')
    await b.snap('invitation-welcome')
    await b.button('Create a profile')
    await b.fill('name', 'Billie')
    await b.fill('password', phrase)
    await b.click('[name=consent]')
    await b.button('Create profile')
    await b.button('Later in Settings')
    await b.has('Meet Ari?', 'dialog')
    await b.snap('meeting-offer')
    assert.deepEqual(await b.js('[window.dials,window.media]'), [0, 0])
    await b.button('Connect screens')
    assert.deepEqual(await words(a), await words(b))
    assert.deepEqual(await b.js('[window.dials,window.media]'), [1, 0])
    await confirm(a)
    await b.has('Ari confirmed', 'dialog')
    await confirm(b)
    await linked(a)
    await linked(b)
    await b.button('Done')
    await b.button('My network')
    await b.has('Ari', '.peopleList')
    await a.clean()
    await b.clean()
  },
)
test(
  'a locked profile can dismiss the invitation before unlocking or decline it after unlocking',
  localOnly,
  async (t) => {
    const { a, b } = await setup(t)
    await start(a)
    const link = await phoneLink(a)
    await fromCamera(b, link)
    await b.snap('invitation-locked')
    await b.button('Dismiss meeting')
    await b.fill('password', phrase)
    await b.button('Unlock')
    await b.ready()
    assert.ok(await b.js('!document.querySelector("dialog[open]") && !dials && !media'))
    await b.js('location.hash=' + JSON.stringify(new URL(link).hash))
    await b.has('Meet Ari?', 'dialog')
    await b.button('Decline meeting')
    assert.deepEqual(await b.js('[location.hash,window.dials,window.media]'), ['', 0, 0])
    await b.go('/test')
    await b.send('Page.navigate', { url: link })
    await b.has('Meet Ari in person?')
    await b.fill('password', phrase)
    await b.button('Unlock')
    await b.has('Meet Ari?', 'dialog')
    assert.deepEqual(await b.js('[location.hash,window.dials,window.media]'), ['', 0, 0])
    await b.button('Decline meeting')
    await b.button('Messages')
    await b.has('No conversations yet', 'main')
    await a.clean()
    await b.clean()
  },
)

test(
  'a pasted meeting code can be reviewed from the invitation box without connecting',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const a = await tab(site)
    const b = await tab(site, { width: 320, height: 720 })
    await a.enroll('Ari')
    await redirectLocal(a)
    await redirectLocal(b)
    const raw = await start(a)
    const link = await phoneLink(a)
    await b.js(
      'window.dials = 0; window.media = 0; window.WebSocket=class extends window.WebSocket {constructor(...args) { super(...args); window.dials++ }}; navigator.mediaDevices.getUserMedia=async()=>{window.media++;throw new DOMException("Camera unavailable","NotFoundError")}',
    )
    await b.button('I have a group invitation')
    const enter = async (code) => {
      await b.fill('privateLink', code)
      await b.button('Review invitation')
      await b.has('Review meeting', 'dialog[open]')
      assert.equal(
        await b.js('document.querySelectorAll("dialog[open] button.primary:not([hidden])").length'),
        1,
      )
    }
    await enter('llap:meet:1:bad')
    await b.button('Review meeting')
    await b.has('incomplete or expired', 'dialog[open]')
    await enter(link)
    await b.fill('privateLink', 'different')
    assert.equal(
      await b.js('document.querySelector("dialog[open]").innerText.includes("Review meeting")'),
      false,
    )
    await enter(raw)
    assert.equal(await b.js('document.querySelector("[name=privateLink]").value'), '')
    await b.snap('meeting-via-invitation')
    await b.button('Review meeting')
    await b.has('Meet Ari in person?', '.incomingMeeting')
    await b.button('Dismiss meeting')
    await b.enroll('Blair')
    await b.button('I have a group invitation')
    await enter(link)
    await b.button('Review meeting')
    await b.has('Meet Ari?', 'dialog')
    assert.deepEqual(await b.js('[window.dials,window.media,location.hash]'), [0, 0, ''])
    await b.button('Connect screens')
    assert.deepEqual(await words(a), await words(b))
    await b.button('Something doesn’t match')
    await a.clean()
    await b.clean()
  },
)

test(
  'mixing a group invitation, a meeting code and an offline update never joins or confirms',
  localOnly,
  async (t) => {
    const { site, a, b } = await setup(t)
    await b.size(360, 760)
    await b.button('Link up')
    const update = await b.packet()
    const meeting = await start(a)
    await b.accept(meeting)
    await b.has('That’s a meeting code', 'dialog')
    await b.click('.toast.problem')
    await b.closeModal()
    await paste(a, update)
    await a.has('That looks like an update', 'dialog [role=status]')
    await a.js(
      'window.trips=[]; const fetchSite=window.fetch; window.fetch=(url,...opts)=>{if(String(url).startsWith("https://group.example")){trips.push(url);return Promise.reject(Error("Unexpected request"))}return fetchSite(url,...opts)}',
    )
    const { invitationText } = await import('../docs/protocol/relay-access.js')
    const group = (origin) =>
      invitationText({ origin, code: 'A'.repeat(43), until: Date.now() + 60000 })
    await paste(a, group('https://first.example'))
    await a.has('Review group invitation', 'dialog')
    assert.equal(await a.js('document.querySelector("[name=invite]").value'), '')
    await a.fill('invite', 'different')
    assert.equal(
      await a.js('document.querySelector("dialog").innerText.includes("Review group invitation")'),
      false,
    )
    await paste(a, site.url + '/#' + group('https://group.example'))
    await a.button('Review group invitation')
    await a.has('Join this group?', 'dialog h2')
    await a.has('https://group.example', 'dialog')
    assert.equal(
      await a.js('document.querySelector("dialog").innerText.includes("first.example")'),
      false,
    )
    assert.deepEqual(await a.js('[window.trips,packets]'), [[], []])
    await a.button('Continue without joining')
    await a.button('Messages')
    await a.has('No conversations yet', 'main')
    await a.clean()
    await b.clean()
  },
)

test(
  'a removal received in another tab stops a comparison before sending any history',
  localOnly,
  async (t) => {
    const { site, a, b } = await setup(t)
    const phone = await tab(site)
    await pair(a, phone)
    await redirectLocal(phone)
    const code = await start(phone)
    await start(b)
    await paste(b, code)
    assert.deepEqual(await words(phone), await words(b))
    await confirm(phone)
    await b.has('Ari confirmed', 'dialog')
    const other = await tab(site, { context: b.context })
    await other.fill('password', phrase)
    await other.button('Unlock')
    await other.ready()
    await deviceMenu(a)
    await a.button('Remove')
    await a.fill('currentPassword', phrase)
    await a.button('Remove device')
    await a.has('Device removed', 'dialog')
    await a.button('Exchange updates')
    await other.button('Account and settings')
    await other.button('Exchange updates')
    await other.accept(await a.packet())
    await other.has('Added', 'dialog')
    await confirm(b)
    await b.has('Meeting stopped', 'dialog')
    assert.deepEqual(await b.js('packets'), [])
    await b.closeModal()
    await b.button('Messages')
    await b.has('No conversations yet', 'main')
    for (const p of [phone, a, b, other]) await p.clean()
  },
)
