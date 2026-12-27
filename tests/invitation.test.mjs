// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { audio, record, ready, photo } from './chat-media.mjs'
import { tab, connectRelay, phrase } from './flows.mjs'
import { saveBackup, openFile } from './backup.mjs'
import { pair, secondPhrase, checkLocalProfile } from './pair.mjs'
import { invitationText } from '../docs/protocol/relay-access.js'

import { phone, options, setup, create, open, confirm, getInvite } from './invited.mjs'

test(
  'the organizer sees shared space separately from device limits before posts stop',
  options,
  async (t) => {
    const { site, url, r } = await setup(t, { maxRecords: 5 })
    const a = await tab(site, phone)
    await create(a, url, 'Pat')
    await confirm(a)
    for (let i = 0; i < 3; i++) {
      const invitation = r.access.issue()
      const b = await tab(site, phone)
      await create(b, site.url + '/#' + invitationText(invitation), 'Friend ' + i)
      await confirm(b)
    }
    await a.has('Shared history is almost full.', 'main')
    await a.button('Review storage')
    await a.has('4 of 5', 'dialog')
    await a.has('At least 80% full', 'dialog')
    await a.has('Local profile', 'dialog')
    await a.has('4 of 25', 'dialog')
    assert.equal(
      await a.js('document.querySelector("meter[aria-label=\\"Shared records\\"]")?.value'),
      4,
    )
  },
)
test(
  'an invitation waits for consent, joining shares no link, and members catch up after a service restart',
  options,
  async (t) => {
    const setupInfo = await setup(t)
    const { site, url, traffic, base } = setupInfo
    const a = await tab(site, phone)
    await create(a, url, 'Robin')
    await a.snap('join-service')
    await a.button('Join this group')
    assert.equal(traffic.length, 0)
    assert.equal(setupInfo.r.net.events.size, 0)
    await confirm(a)
    assert.equal(setupInfo.r.net.events.size, 1)
    await a.button('Messages')
    await a.has('No conversations yet', 'main')
    const friend = await getInvite(a)
    assert.equal(new URL(friend).origin, site.url)
    const b = await tab(site, phone)
    const count = traffic.filter((item) => item.method === 'POST').length
    await open(b, friend)
    await b.has('Accounts are for people only', '.pitchCopy')
    await b.has('link up in person', '.incomingMeeting')
    assert.doesNotMatch(
      await b.js('document.querySelector(".pitchCopy").innerText'),
      /who connects you/,
    )
    await b.snap('invitation-service')
    await b.button('Dismiss invitation')
    await b.has('who connects you', '.pitchCopy')
    assert.equal(traffic.filter((item) => item.method === 'POST').length, count)
    await create(b, friend, 'Alex')
    await b.has('This won’t add you to a chat', 'dialog')
    await b.has('who messaged whom', 'dialog')
    await confirm(b)
    await b.button('Messages')
    await b.has('No conversations yet', 'main')
    assert.equal(setupInfo.r.net.events.size, 2)
    await b.button('Account and settings')
    await b.click('.settingsMore:has(.presets) > summary')
    await b.click('.settingsMore:has([name=chatMedia]) > summary')
    await b.has('Invitation-only · ' + base, 'dialog')
    assert.doesNotMatch(
      await b.js('document.querySelector(".settingsMenu").textContent'),
      /Invite someone/,
    )
    assert.equal(
      await b.js('document.querySelector("dialog").textContent.includes("Invite a friend")'),
      false,
    )
    await b.closeModal()
    await connectRelay(a, b, setupInfo.r)
    await a.button('Message')
    await a.fill('text', 'Before the pause')
    await a.button('Send message')
    await a.has('Before the pause', '.bubbles')
    await b.wait('document.querySelector("nav [data-unread]")?.dataset.unread==="1"')
    await a.clean()
    await b.close()
    await a.fill('text', 'Testing an invitation only room')
    await setupInfo.restart()
    await a.has('Messages paused', 'dialog')
    assert.ok(
      !(await a.js('document.querySelector("dialog").innerText.includes("Before the pause")')),
    )
    assert.equal(await a.js('document.querySelector("dialog [name=text]")'), null)
    await a.wait(
      'document.querySelector("dialog [name=text]")?.value==="Testing an invitation only room"',
      12000,
    )
    await a.has('Draft saved', 'dialog')
    await a.button('Send message')
    await a.has('Testing an invitation only room', '.bubbles')
    const other = await tab(site, { ...phone, context: b.context })
    await other.fill('password', phrase)
    await other.button('Unlock')
    await other.button('Open conversation')
    await other.has('Testing an invitation only room', '.bubbles')
    await other.fill('text', 'I see it')
    await other.button('Send message')
    await a.has('I see it', '.bubbles')
    assert.ok(traffic.every((r) => !r.path.includes('join:') && !r.referer && !r.cookie))

    // The deliberate restart discarded the old bearer. Chromium records
    // a 401 for that one request before the active device logs in again.
    assert.deepEqual(site.errors.splice(0), [
      'Failed to load resource: the server responded with a status of 401 (Unauthorized)',
    ])
    await a.clean()
    await other.clean()
  },
)
test(
  'an existing first profile can join and pair a separate device without a second invitation',
  options,
  async (t) => {
    const { url, site, base, r } = await setup(t)
    const a = await tab(site)
    await a.enroll('Casey')
    await a.js('location.hash=' + JSON.stringify(new URL(url).hash))
    await a.has('Join this group?', 'dialog')
    await confirm(a, false)
    assert.equal(r.net.people.size, 1)
    const b = await tab(site)
    await pair(a, b, base, true)
    await b.button('New post')
    await b.fill('text', 'From a linked device')
    await b.button('Post publicly')
    await a.has('From a linked device', 'main')
    await b.button('Account and settings')
    assert.equal(
      await b.js('document.querySelector("dialog").innerText.includes("Invite a friend")'),
      false,
    )
    await a.clean()
    await b.clean()
  },
)

test(
  'losing the first receipt and reopening the invitation retries the same saved profile',
  options,
  async (t) => {
    const { site, url, r, traffic } = await setup(t)
    const original = await tab(site, phone)
    await create(original, url, 'Jo')
    await original.js(
      '(' +
        function () {
          const send = window.fetch
          window.fetch = async function (url, init) {
            const response = await send(url, init)
            if (new URL(url).pathname === '/v1/events' && init?.method === 'POST') {
              await response.text()
              throw new TypeError('Failed to fetch')
            }
            return response
          }
        }.toString() +
        ')()',
    )
    await original.click('[name=agree]')
    await original.button('Join this group')
    await original.has('Your profile is saved in this browser', 'dialog')
    assert.equal(r.net.events.size, 1)
    const before = r.net.tip
    const saved = await original.js(
      'import("/app/store.js").then(async m=>m.stored()).then(v=>({browser:v.browser,id:v.id,serialized:JSON.stringify(v)}))',
    )
    assert.equal(saved.browser, true)
    assert.equal(saved.id, [...r.net.people.keys()][0])
    assert.equal(saved.serialized.includes(url.split(':').at(-2)), false)
    await original.close()
    const later = await tab(site, { context: original.context })
    await open(later, url)
    await later.fill('password', phrase)
    await later.button('Unlock')
    await later.has('Join this group?', 'dialog')
    await confirm(later, false)
    await later.has('Invite your first friend', 'main')
    assert.equal(r.net.tip, before)
    assert.equal(
      traffic.filter((item) => item.method === 'POST' && item.path === '/v1/events').length,
      2,
    )
    await later.clean()
  },
)
test(
  'losing an admission response can be resumed after a restart with neither the link nor automatic contact',
  options,
  async (t) => {
    const service = await setup(t)
    const { site, url, traffic, base } = service
    const first = await tab(site, phone)
    await create(first, url, 'Linh')
    await first.js(
      '(' +
        function () {
          const send = window.fetch
          window.fetch = async function (url, init) {
            const response = await send(url, init)
            if (new URL(url).pathname === '/v1/access/session') {
              await response.text()
              throw new TypeError('Failed to fetch')
            }
            return response
          }
        }.toString() +
        ')()',
    )
    await first.click('[name=agree]')
    await first.button('Join this group')
    await first.has('Your profile is saved in this browser', 'dialog')
    assert.equal(service.r.net.people.size, 0)
    await first.close()
    await service.restart()
    const hits = traffic.length
    const later = await tab(site, { ...phone, context: first.context })
    await later.fill('password', phrase)
    await later.button('Unlock')
    await later.has('Finish joining this group?', 'main')
    await later.button('Review signup')
    await later.has(base, 'dialog')
    await later.snap('resume-signup')
    await later.button('Finish signup')
    assert.equal(traffic.length, hits)
    await later.click('[name=agree]')
    await later.button('Finish signup')
    await later.has('Invite your first friend', 'main')
    assert.equal(service.r.net.people.size, 1)
    assert.equal(traffic.filter((v) => v.method === 'POST' && v.path === '/v1/events').length, 1)
    await later.clean()
  },
)
test(
  'a restricted backup is restored offline first and can be reviewed and moved back with the same identity',
  options,
  async (t) => {
    const { site, url, r, base, traffic } = await setup(t)
    const a = await tab(site)
    await create(a, url, 'Sky')
    await confirm(a)
    const file = await saveBackup(site, a)
    await a.wait('!document.querySelector("dialog[open]")')
    await a.button('New post')
    await a.fill('text', 'After the last backup')
    await a.button('Post publicly')
    await a.has('After the last backup', 'main')
    await a.button('Account and settings')
    await a.button('Lock 302 now')
    await a.has('Welcome back', '.gate')
    await a.close()
    const count = traffic.length
    const copy = await tab(site)
    await copy.button('I have a profile')
    await openFile(copy, file)
    await copy.fill('password', phrase)
    await copy.button('Unlock')
    await copy.has('Finish restoring', 'dialog')
    assert.deepEqual(
      traffic.slice(count).map(({ method, path }) => [method, path]),
      [],
    )
    async function check() {
      await copy.fill('server', base)
      await copy.click('[name=restricted]')
      await copy.button('Check relay')
      await copy.has('History matches', 'dialog')
      await copy.click('[name=trust]')
    }
    await copy.button('Check with a relay')
    await check()
    await copy.button('Check and add changes')
    await copy.has('After the last backup', 'dialog')
    await copy.click('[name=retired]')
    await copy.button('Resume using this profile')
    await copy.has('Ready to publish')
    await copy.button('Account and settings')
    await copy.button('Shared relay')
    await check()
    await copy.button('Use this relay')
    await copy.has('Using the shared relay')
    await copy.button('Account and settings')
    await copy.has('Invite a friend', 'dialog')
    assert.equal(r.net.events.size, 2)
    assert.equal(
      traffic.slice(count).some((r) => r.path === '/v1/events' && r.method === 'POST'),
      false,
    )
    await copy.clean()
  },
)

test(
  'a trio can return for a shared file without pulling it into previews, backups or search',
  options,
  async (t) => {
    const { site, url, r, traffic, file } = await setup(t, {
      maxMediaBytes: 1024 * 1024,
      mediaDays: 90,
    })
    const join = async (name) => {
      const p = await tab(site, phone)
      await create(
        p,
        name === 'Jesse' ? url : site.url + '/#' + invitationText(r.access.issue()),
        name,
      )
      await confirm(p)
      return p
    }
    const a = await join('Jesse'),
      b = await join('Mira'),
      c = await join('June')
    await connectRelay(a, b, r)
    await connectRelay(a, c, r)
    await b.close()
    await a.button('Messages')
    await a.button('New group')
    await a.fill('group', 'Late links')
    await a.click('.pickPerson:nth-child(1) input')
    await a.click('.pickPerson:nth-child(2) input')
    await a.button('Start conversation')
    await a.fill('text', 'My next idea')
    await a.has('Draft saved', 'dialog')
    const before = r.stats().historyBytes
    const reads = () =>
      traffic.filter((r) => r.path === '/v1/media/read' && r.method === 'POST').length
    await photo(a)
    await a.has('Load on request · up to 90 days', 'dialog')
    assert.equal(await a.js('document.querySelector("[name=keepFile]:checked").value'), 'service')
    await a.snap('service-photo-choice')
    await a.button('Send photo')
    await a.has('A quiet place to meet', '.bubbles')
    await a.has('Shared for up to 90 days', '.bubbles')
    assert.equal(await a.js('document.querySelector("[name=text]").value'), 'My next idea')
    const afterPhoto = r.stats()
    assert.equal(afterPhoto.mediaFiles, 1)
    assert.ok(afterPhoto.historyBytes - before < 3000)
    assert.ok(afterPhoto.mediaBytes > 50000)
    assert.equal(reads(), 0)
    await audio(a)
    await record(a)
    await a.fill('caption', 'Listen for the train')
    await a.button('Send voice note')
    await a.has('Listen for the train', '.bubbles')
    assert.equal(r.stats().mediaFiles, 2)
    assert.ok(r.stats().historyBytes - before < 6000)
    await a.closeModal()
    await a.button('Account and settings')
    await a.button('Storage space')
    await a.has('Temporary files', 'dialog')
    await a.snap('service-file-usage')
    await a.closeModal()
    const returning = await tab(site, { ...phone, context: b.context })
    await returning.fill('password', phrase)
    await returning.button('Unlock')
    await returning.has('2 unread messages', 'main')
    await returning.button('Open conversation')
    await returning.has('A quiet place to meet', '.bubbles')
    await returning.has('Listen for the train', '.bubbles')
    await returning.snap('temporary-files')
    await returning.button('Find in chat')
    await returning.fill('chatSearch', 'old station')
    await returning.has('1 match', 'dialog')
    await returning.click('.foundEntry')
    await returning.has('A quiet place to meet', '.bubbles')
    assert.equal(reads(), 0)
    await returning.button('Show photo')
    await returning.wait('document.querySelector(".messageMedia img")?.naturalWidth > 0')
    await returning.button('Enlarge photo')
    await returning.wait('document.querySelector(".photoViewer img")?.naturalWidth > 0')
    await returning.button('Back to conversation')
    await returning.wait('document.querySelector(".messageMedia img")?.naturalWidth > 0')
    assert.equal(reads(), 1)
    await returning.button('Open voice note')
    await ready(returning)
    assert.equal(reads(), 2)
    assert.ok(await returning.js('document.querySelector("dialog audio").paused'))
    await returning.closeModal()
    await returning.button('Account and settings')
    await returning.click('.settingsMore:has([name=chatDownloads]) summary')
    await returning.click('[name=chatDownloads]')
    await returning.has('Saved on this device.')
    await returning.closeModal()
    await returning.button('Messages')
    await returning.click('.openChat')
    await returning.wait('document.querySelector(".messageMedia img")?.naturalWidth > 0')
    await returning.js('document.querySelector(".bubbles").scrollTop=10000')
    await ready(returning)
    assert.equal(reads(), 4)
    assert.ok(await returning.js('document.querySelector("dialog audio").paused'))
    await returning.closeModal()
    await returning.clean()
    // Expired bytes are unavailable but the caption stays useful.
    const db = new DatabaseSync(file)
    db.exec('UPDATE relay_media SET expires=0')
    db.close()
    await c.button('Open conversation')
    await c.has('A quiet place to meet', '.bubbles')
    await c.button('Show photo')
    await c.has('File unavailable. It may have expired.', '.bubbles')
    await c.has('Near the old station', '.bubbles')
    assert.equal(await c.js('document.querySelector(".messageMedia img")'), null)
    assert.equal(reads(), 5)
    assert.deepEqual(site.errors.splice(0), [
      'Failed to load resource: the server responded with a status of 404 (Not Found)',
    ])
    await c.fill('text', 'I can still reply here.')
    await c.button('Send message')
    await c.has('I can still reply here.', '.bubbles')
    await photo(c)
    await c.click('[name=keepFile][value=inline]')
    await c.fill('alt', 'Another meeting place')
    const previous = r.stats().historyBytes
    await c.button('Send photo')
    await c.has('Another meeting place', '.bubbles')
    assert.ok(r.stats().historyBytes - previous > 50000)
    assert.equal(r.stats().mediaFiles, 0)
    assert.equal(reads(), 5)
    for (const { referer, cookie, path } of traffic.filter((x) => x.path.startsWith('/v1/media'))) {
      assert.equal(referer, undefined)
      assert.equal(cookie, undefined)
      assert.ok(['/v1/media', '/v1/media/read'].includes(path))
    }
    await c.clean()
  },
)

test(
  'an invited profile can keep the second device local or omit the service address from an approval',
  options,
  async (t) => {
    const { site, url, base, r } = await setup(t)
    const a = await tab(site, phone)
    await create(a, url, 'Alex')
    await confirm(a)
    const copy = await tab(site, phone)
    await pair(a, copy, base, true, { connect: false })
    await checkLocalProfile(copy)
    assert.equal(await copy.js('window.serviceRequests'), 0)
    await copy.go()
    await copy.fill('password', secondPhrase)
    await copy.button('Unlock')
    await checkLocalProfile(copy)
    await copy.clean()
    const manual = await tab(site, phone)
    await pair(a, manual, base, true, {
      share: false,
      duplicate: 'Living room laptop',
      name: 'Travel phone',
    })
    await manual.button('Write a post')
    await manual.fill('text', 'Checking the address I entered myself')
    await manual.button('Post publicly')
    await a.has('Checking the address I entered myself', 'main')
    assert.equal(r.net.people.size, 1)
    assert.equal(r.net.devices.size, 2)
    await manual.clean()
    await a.clean()
  },
)
