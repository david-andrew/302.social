// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, phrase } from './flows.mjs'
import { identity, utf, encode } from '../docs/protocol/events.js'
import { protect, unlock } from '../docs/app/vault.js'

test('new passphrases are 16 to 1,024 Unicode code points, with the exact original spelling', async () => {
  const me = await identity()
  for (const entry of [
    'a'.repeat(15),
    '🖖'.repeat(15),
    ' '.repeat(16),
    'x'.repeat(1025),
    '🖖'.repeat(1025),
    'line\nbreak has a problem',
    '\ud800'.repeat(16),
  ]) {
    await assert.rejects(protect(me, entry))
  }
  for (const entry of ['a'.repeat(16), 'z'.repeat(65), 'x'.repeat(1024), '🖖'.repeat(1024)]) {
    const locked = await protect(me, entry)
    assert.deepEqual(await unlock(locked, entry), me)
    if (Array.from(entry).length === 1024)
      await assert.rejects(unlock(locked, Array.from(entry).slice(0, -1).join('') + 'Z'))
  }
})
test('a short passphrase from an earlier release still opens its original keys', async () => {
  const me = await identity(),
    password = 'older phrase'
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12))
  const base = await crypto.subtle.importKey('raw', utf(password), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  )
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf(JSON.stringify(me)))
  const v = {
    version: 1,
    id: me.id,
    password: { salt: encode(salt), iv: encode(iv), data: encode(new Uint8Array(cipher)) },
  }
  assert.deepEqual(await unlock(v, password), me)
})
test('password suggestions and relay setup stay optional, including after filling the field', async (t) => {
  const a = await tab(await fixture(t), { width: 320, height: 720 })
  await a.button('Create a profile')
  await a.has('Suggest a password for me', 'dialog')
  await a.has('kept on this device', 'dialog')
  assert.doesNotMatch(
    await a.js('document.querySelector("dialog").innerText'),
    /Restore from a backup|Generate words|relay/i,
  )
  const controls = () =>
    a.js(
      '[...document.querySelectorAll(".phraseTools select, .phraseTools button, [name=relay]")].map(el=>el.checkVisibility())',
    )
  assert.deepEqual(await controls(), [false, false, false])
  await a.fill('name', 'Sage')
  await a.fill('password', phrase)
  assert.deepEqual(await controls(), [false, false, false])
  await a.snap('suggestions-closed')
  await a.click('.phraseTools summary')
  await a.has('Replace with random words', 'dialog')
  assert.deepEqual(await controls(), [true, true, false])
  await a.snap('suggestions-open')
  await a.click('.phraseTools summary')
  assert.equal(await a.js('document.querySelector("[name=password]").value'), phrase)
  assert.equal(await a.js('!!document.querySelector("[name=keptPhrase]")'), false)
  await a.click('dialog .localSetup summary')
  await a.has('Leave this blank', 'dialog')
  assert.deepEqual(await controls(), [false, false, true])
  await a.fill('relay', 'https://relay.example.org')
  await a.click('[name=publish]')
  await a.click('.signupSetup summary')
  await a.wait(
    '!document.querySelector("[name=publish]").checked && !document.querySelector("[name=relay]").value',
  )
  await a.click('[name=consent]')
  await a.button('Create profile')
  await a.button('Later in Settings')
  await a.ready()
  await a.clean()
})
test('setup keeps a long paste intact and changing the passphrase preserves history', async (t) => {
  const site = await fixture(t),
    a = await tab(site)
  await a.size(360, 840)
  await a.button('Create a profile')
  const valid = () => a.js('document.querySelector("[name=password]").checkValidity()')
  for (const n of [15, 16, 64, 65, 1023, 1024, 1025]) {
    await a.fill('password', '🖖'.repeat(n))
    assert.equal(await valid(), n >= 16 && n <= 1024)
    assert.equal(
      await a.js('document.querySelector("dialog").innerText.includes("1,024")'),
      n > 1024,
    )
    assert.equal(
      await a.js('Array.from(document.querySelector("[name=password]").value).length'),
      n,
    )
  }
  await a.has('Remove 1 to continue')
  await a.button('Show passphrase')
  assert.equal(await a.js('document.querySelector("[name=password]").type'), 'text')
  await a.button('Hide passphrase')
  await a.fill('password', '')
  assert.ok(await a.js('document.querySelector(".phraseCount").hidden'))
  assert.equal(
    await a.js('document.querySelector("[name=password]").placeholder'),
    'At least 16 characters',
  )
  await a.snap('setup-mobile')
  await a.closeModal()
  await a.enroll('Rowan')
  await a.button('Write a post')
  await a.fill('text', 'My saved history.')
  await a.button('Post publicly')
  await a.has('My saved history.')
  await a.button('Account and settings')
  const id = await a.js('document.querySelector("dialog code").textContent')
  await a.button('Change passphrase')
  assert.equal(await a.js('document.querySelector(".phraseTools details").open'), false)
  const next = '🖖'.repeat(1024)
  await a.fill('currentPassword', phrase)
  await a.button('Show current passphrase')
  assert.equal(await a.js('document.querySelector("[name=currentPassword]").type'), 'text')
  await a.button('Hide current passphrase')
  await a.fill('newPassword', next)
  await a.fill('repeat', next)
  await a.button('Save passphrase')
  await a.has('Passphrase changed')
  await a.button('Done')
  await a.go('/index.html')
  await a.has('Welcome back')
  await a.snap('returning-mobile')
  await a.button('Show passphrase')
  assert.equal(await a.js('document.querySelector("[name=password]").type'), 'text')
  await a.button('Hide passphrase')
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.has('Couldn’t unlock this profile.', '.gate [role=alert]')
  await a.wait('!document.querySelector(".gate [name=password]").disabled')
  await a.click('.unlockHelp summary')
  await a.has('Help with a lost device', '.unlockHelp')
  await a.snap('returning-help')
  await a.fill('password', next)
  assert.ok(await a.js('document.getElementById("unlockProblem").hidden'))
  await a.button('Unlock')
  await a.has('My saved history.')
  await a.button('Account and settings')
  assert.equal(await a.js('document.querySelector("dialog code").textContent'), id)
  await a.clean()
})

test('offline generation uses five to eight private words and keeps them out of public history', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.wait('Boolean(navigator.serviceWorker.controller)')
  await a.send('Network.enable')
  await a.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  })
  await a.button('Create a profile')
  await a.fill('name', 'Sage')
  await a.js('document.querySelector("[name=consent]").click()')
  await a.click('.phraseTools summary')
  assert.equal(await a.js('document.querySelector(".phraseTools select").value'), '6')
  for (const n of [6, 5, 7, 8]) {
    await a.js('document.querySelector(".phraseTools select").value=' + n)
    await a.button(n === 6 ? 'Generate words' : 'Generate again')
    await a.wait('document.querySelector("[name=password]").value.split(" ").length===' + n)
    assert.ok(
      await a.js(
        'document.querySelector("[name=password]").type==="password"&&document.querySelector(".secretWords").hidden&&document.querySelector("[name=password]").checkValidity()',
      ),
    )
    assert.ok(await a.js('!document.querySelector("[name=keptPhrase]").checkValidity()'))
  }
  await a.click('.phraseTools summary')
  assert.ok(await a.js('document.querySelector("[name=keptPhrase]").checkVisibility()'))
  assert.equal(await a.js('document.querySelector("dialog form").checkValidity()'), false)
  await a.button('Show passphrase')
  assert.ok(
    await a.js(
      'document.querySelector(".secretWords").textContent===document.querySelector("[name=password]").value',
    ),
  )
  await a.button('Hide passphrase')
  assert.ok(await a.js('document.querySelector(".secretWords").textContent===""'))
  await a.js(
    'globalThis.secret=document.querySelector("[name=password]").value;document.querySelector("[name=keptPhrase]").click()',
  )
  await a.button('Create profile')
  await a.button('Later in Settings')
  await a.button('Account and settings')
  await a.button('Exchange updates')
  await a.packet()
  assert.ok(await a.js('!document.body.innerText.includes(secret)'))
  assert.ok(
    await a.js(
      '(async()=>{const t=await import("./protocol/transfer.js");const update=await t.readTransferText(document.querySelector("[name=mine]").value);return !JSON.stringify([...update.net.events.values()]).includes(secret)})()',
    ),
  )
  await a.clean()
})

test('a slow signup locks its submitted choices, ignores a second tap and lets the person retry', async (t) => {
  const site = await fixture(t)
  const a = await tab(site, { width: 320, height: 680 })
  await a.button('Create a profile')
  await a.fill('name', 'Sage')
  await a.fill('password', phrase)
  await a.js('document.querySelector("[name=consent]").click()')
  // Hold one submission open without timing assumptions about the device.
  await a.js(`(async()=>{
    const {Session} = await import('/app/session.js')
    const create = Session.create
    window.attempts = 0
    Session.create = async (...args) => {
      if (++window.attempts > 1) return create(...args)
      await new Promise(resolve => { window.releaseSignup = resolve })
      throw Error("Test pause ended")
    }
  })()`)
  await a.button('Create profile')
  await a.has('Creating profile…', 'dialog')
  assert.deepEqual(
    await a.js(`(()=>{
    const f = document.querySelector('dialog form')
    f.requestSubmit()
    return [attempts, f.querySelector('button[type=submit]').disabled,
      f.elements.name.disabled, f.elements.password.disabled, f.elements.consent.disabled]
  })()`),
    [1, true, true, true, true],
  )
  await a.js('releaseSignup()')
  await a.has('Test pause ended', 'dialog form [role=alert]')
  assert.equal(await a.js('document.querySelector(".toast.problem")'), null)
  await a.wait('!document.querySelector("dialog form").hasAttribute("aria-busy")')
  assert.ok(
    await a.js(`(()=>{
    const f = document.querySelector('dialog form')
    return !f.elements.password.disabled && f.elements.name.value === 'Sage' &&
      f.elements.consent.checked && f.checkValidity()
  })()`),
  )
  await a.fill('name', '   ')
  assert.ok(await a.js('document.querySelector("dialog form [role=alert]").hidden'))
  await a.button('Create profile')
  await a.has('Enter a name your friends will recognize', 'dialog form [role=alert]')
  assert.equal(await a.js('attempts'), 1)
  await a.fill('name', 'Sage')
  await a.button('Create profile')
  await a.button('Later in Settings')
  await a.ready()
  assert.equal(await a.js('attempts'), 2)
  await a.clean()
})
