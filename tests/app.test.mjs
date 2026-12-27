// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, connect, transfer, phrase } from './flows.mjs'
import { serve } from '../server.mjs'

test('phone navigation counts the system bar once, including after leaving fullscreen', async (t) => {
  const a = await tab(await fixture(t), { startPath: '/mock/', width: 411, height: 752 })
  await a.ready()
  await a.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  const check = async (inset) => {
    const bar = await a.js(`(() => {
      const nav = document.querySelector('.left nav')
      const css = getComputedStyle(nav)
      return {
        bottom: innerHeight - nav.getBoundingClientRect().bottom,
        extra: parseFloat(css.paddingBottom) - parseFloat(css.paddingTop),
        tappable: [...nav.querySelectorAll('button')].every(button => {
          const r = button.getBoundingClientRect()
          return button.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2))
        })
      }
    })()`)
    assert.deepEqual(bar, { bottom: 0, extra: inset, tappable: true })
  }
  await check(0)
  await a.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 48 } })
  await check(48)
  // Exercise the Firefox rule in Chromium. Only substitute the feature
  // probe, keeping the real touch and display-mode queries active.
  await a.js(`(() => {
    const sheet = [...document.styleSheets].find(s => s.href?.endsWith('/style.css'))
    const rule = [...sheet.cssRules].find(r => r.conditionText?.includes('-moz-appearance'))
    sheet.insertRule(rule.cssText.replace('-moz-appearance', 'appearance'), sheet.cssRules.length)
  })()`)
  await check(0)
  await a.js('document.documentElement.requestFullscreen()')
  await check(48)
  await a.js('document.exitFullscreen()')
  await check(0)
  await a.clean()
})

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
  await transfer(a, b)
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
  await a.has('Storage and backups', 'dialog')
  assert.equal(await a.js('document.querySelectorAll(".settingsMore[open]").length'), 0)
  assert.doesNotMatch(
    await a.js('document.querySelector("dialog").innerText'),
    /protocol|public profile key|relay|Troubleshooting/,
  )
  assert.doesNotMatch(
    await a.js('document.querySelector(".settingsMenu").textContent'),
    /Network polls|Consensus|Translations|Invite someone/,
  )
  await a.snap('settings-compact')
  const menu = () => a.js('document.querySelector(".settingsMenu").innerText')
  assert.doesNotMatch(
    await menu(),
    /Automatic lock|Private|Version|Change passphrase|Forget this profile/,
  )
  assert.match(await menu(), /Lock 302 now/)
  assert.equal(await a.js('document.querySelectorAll(".settingsMenu .i-Lock").length'), 1)
  await a.click('.settingsMore:has(.i-Clock) > summary')
  await a.snap('settings-sign-in')
  await a.has('Unlock again in a new tab or after a reload', 'dialog')
  await a.has('Change passphrase', 'dialog')
  await a.fill('findSetting', 'fingerprint')
  assert.match(await menu(), /Remember this device/)
  assert.doesNotMatch(await menu(), /Automatic lock|Change passphrase|Lock 302 now/)
  await a.fill('findSetting', 'backup')
  await a.has('Back up profile', 'dialog')
  assert.doesNotMatch(await menu(), /Forget this profile/)
  await a.fill('findSetting', 'lost phone')
  await a.has('Devices', 'dialog')
  assert.doesNotMatch(await menu(), /Lock 302 now/)
  await a.fill('findSetting', 'host a group')
  assert.ok(
    await a.js(`document.querySelector('.settingsMenu a[href="host.html"]').checkVisibility()`),
  )
  await a.fill('findSetting', 'no such option')
  await a.has('No matching settings', 'dialog')
  await a.fill('findSetting', '')
  await a.has('Automatic lock', 'dialog')
  assert.equal(await a.js('document.querySelectorAll(".settingsMore[open]").length'), 1)
  // Start searching in the same task as opening a second section, before
  // the browser has delivered its toggle event.
  await a.js(`(() => {
    const menu = document.querySelector('.settingsMenu')
    const section = [...menu.querySelectorAll('.settingsMore > summary')]
      .find(el => el.textContent.trim() === 'Storage and backups')
    section.click()
    const search = menu.querySelector('input')
    search.value = 'lost phone'
    search.dispatchEvent(new Event('input'))
  })()`)
  await a.fill('findSetting', '')
  await a.has('Back up profile', 'dialog')
  assert.equal(await a.js('document.querySelectorAll(".settingsMore[open]").length'), 2)
  await a.fill('findSetting', 'public key')
  await a.has('View public profile key', 'dialog')
  assert.doesNotMatch(await menu(), /Copy public profile key/)
  assert.ok(!(await a.js('document.querySelector("dialog .actions details").open')))
  await a.click('dialog .actions details summary')
  await a.has('Copy public profile key', 'dialog')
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

test('a network search can never hide the only contact in Messages', async (t) => {
  const site = await fixture(t)
  const a = await tab(site, { width: 360, height: 740 })
  const b = await tab(site)
  await a.enroll('Jo')
  await b.enroll('Kai')
  await connect(a, b)
  await a.button('Home')
  await a.button('Following')
  assert.equal(
    await a.js(
      '[...document.querySelectorAll("main button")].filter(b=>b.textContent.trim()==="Find people").length',
    ),
    1,
  )
  await a.button('Browse my network')
  await a.fill('people', 'No match')
  await a.has('No match here', '.peopleList')
  await a.button('Messages')
  await a.has('Kai', '.contactList')
  await a.button('Message')
  await a.has('Kai', 'dialog h2')
  await a.closeModal()
  await a.button('My network')
  await a.button('Discover')
  await a.fill('people', 'Kai')
  await a.button('Search my network')
  assert.equal(await a.js('document.querySelector("[name=people]").value'), 'Kai')
  await a.has('Kai', '.peopleList')
  await a.clean()
})
