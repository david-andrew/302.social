// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, connect, phrase } from './flows.mjs'
import { serve } from '../server.mjs'

test('sample, threaded discussions, search, explicit outside follows and a rehearsal', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.go('/mock/')
  await a.ready()
  await a.snap('feed')
  for (const width of [1024, 768, 390, 320]) {
    await a.size(width, 844)
    assert.ok(
      await a.js('document.documentElement.scrollWidth<=document.documentElement.clientWidth'),
      'overflow at ' + width,
    )
    if (width === 390) await a.snap('feed-mobile')
  }
  await a.size(1366, 900)
  await a.button('Open 3 replies')
  await a.size(375, 812)
  assert.doesNotMatch(await a.js('document.querySelector("dialog").innerText'), /Check a claim/)
  assert.equal(await a.js('document.querySelector(".thread [type=submit]").offsetHeight'), 0)
  assert.ok(await a.js('document.querySelector(".comment p").getBoundingClientRect().bottom < 540'))
  await a.snap('reading-replies')
  await a.button('Reply options')
  await a.button('Check a claim')
  await a.has('By Sentinel Beach?', 'dialog')
  await a.button('Back')
  await a.button('Back')
  await a.wait('!!document.querySelector(".thread [name=reply]")')
  await a.fill('reply', 'Can we visit by bus?')
  await a.has('Post reply', 'dialog')
  await a.size(1366, 900)
  await a.button('Post reply')
  await a.has('Can we visit by bus?', 'dialog')
  await a.button('Upvote')
  await a.wait(
    'document.querySelector("dialog [aria-label=Upvote]").getAttribute("aria-pressed")==="true"',
  )
  await a.closeModal()
  await a.button('Bookmark')
  await a.wait('!!document.querySelector("[aria-label=\\"Remove bookmark\\"]")')
  await a.button('Saved')
  await a.has('Saved posts')
  await a.fill('search', 'Oakland')
  await a.has('Search results')
  await a.button('Clear search')
  await a.button('Find people')
  await a.has('Robin')
  await a.button('Follow')
  await a.wait(
    '!!document.querySelector(".peopleList button.secondary")?.textContent.includes("Following")',
  )
  await a.button('Home')
  await a.button('Following')
  await a.has('first ferry')
  assert.equal(await a.js('document.body.innerText.includes("first lemons")'), false)
  await a.button('Robin')
  await a.has('neither of you can message the other', 'dialog')
  assert.ok(!(await a.js('document.querySelector("dialog").innerText.includes("Message")')))
  await a.closeModal()
  await a.button('Link up')
  await a.button('Try a sample link')
  await a.button('We’re together · Confirm')
  await a.button('Simulate their confirmation')
  await a.has('You’re linked!', 'dialog')
  await a.snap('link')
  await a.closeModal()
  await a.clean()
})
test('static 302.social can link two browsers by hand, deliver a note and open offline', async (t) => {
  const requests = []
  const site = await fixture(t, (req, res) => {
    requests.push(req.url)
    return serve(req, res)
  })
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Avery')
  await b.enroll('Blair')
  await connect(a, b)
  await a.button('New post')
  await a.fill('text', 'The picnic is at noon.')
  await a.button('Post publicly')
  await a.has('The picnic')
  await a.button('Messages')
  await a.button('Message')
  await a.fill('text', 'A private note')
  await a.button('Save to chat')
  await a.has('A private note', 'dialog')
  await a.closeModal()
  await a.button('Link up')
  await b.button('Link up')
  await b.accept(await a.packet())
  await b.has('Avery', 'dialog')
  await b.closeModal()
  await b.has('The picnic')
  await b.button('Messages')
  await b.button('Message')
  await b.has('A private note', 'dialog')
  await b.clean()
  await a.wait('Boolean(navigator.serviceWorker.controller)')
  await a.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  })
  await a.go('/index.html')
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.has('The picnic')
  assert.equal(
    requests.some((url) => url.startsWith('/v1/')),
    false,
  )
  await a.clean()
})

test('a visitor sees setup, a returning person sees a lock, and samples touch no device data', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.has('Create a profile')
  await a.snap('welcome')
  assert.ok(!(await a.js('document.body.innerText.includes("Maya")')))
  await a.size(390, 844)
  await a.snap('welcome-mobile')
  for (const width of [320, 720, 800, 1100]) {
    await a.size(width, 844)
    assert.ok(
      await a.js('document.documentElement.scrollWidth<=document.documentElement.clientWidth'),
    )
  }
  await a.button('I have a profile')
  await a.has('Restore from a backup')
  await a.closeModal()
  await a.enroll('Casey')
  await a.wait('Boolean(navigator.serviceWorker.controller)')
  await a.go('/mock/')
  await a.ready()
  assert.ok(!(await a.js('document.body.innerText.includes("Casey")')))
  await a.go('/index.html')
  await a.has('Welcome back')
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.ready()
  await a.button('Profile')
  await a.has('Casey')
  await a.size(320, 720)
  await a.button('Account settings')
  await a.has('Devices', 'dialog')
  await a.has('Chats and sharing', 'dialog')
  await a.has('Privacy and storage', 'dialog')
  assert.equal(await a.js('document.querySelectorAll(".settingsMore[open]").length'), 0)
  assert.doesNotMatch(
    await a.js('document.querySelector("dialog").innerText'),
    /protocol|public profile key|relay|Troubleshooting/,
  )
  await a.snap('settings-compact')
  await a.fill('findSetting', 'fingerprint')
  assert.equal(
    await a.js('document.querySelector(".settingsMenu").innerText.trim()'),
    'Remember this device',
  )
  await a.fill('findSetting', 'no such option')
  await a.has('No matching settings', 'dialog')
  await a.fill('findSetting', '')
  assert.ok(
    await a.js('document.querySelector("dialog .actions").innerText.includes("Lock this device")'),
  )
  await a.fill('findSetting', 'public key')
  await a.has('View public profile key', 'dialog')
  assert.ok(!(await a.js('document.querySelector("dialog .actions details").open')))
  await a.click('dialog .actions details summary')
  assert.ok(await a.js('document.querySelector("dialog code").offsetHeight > 0'))
  assert.ok(
    await a.js(
      'document.querySelector("dialog").scrollWidth <= document.querySelector("dialog").clientWidth',
    ),
  )
  await a.closeModal()
  await a.clean()
  const fresh = await site.page({ path: '/mock/' })
  await fresh.wait('document.querySelector("main h1")?.textContent==="Your feed"')
  assert.deepEqual(await fresh.js('indexedDB.databases().then(dbs=>dbs.map(d=>d.name))'), [])
  assert.equal(await fresh.js('localStorage.length'), 0)
})
