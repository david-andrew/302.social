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
test('setup keeps a long paste intact and changing the passphrase preserves history', async (t) => {
  const site = await fixture(t),
    a = await tab(site)
  await a.size(360, 840)
  await a.button('Start my network')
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
  await a.button('What’s on your mind?')
  await a.fill('text', 'My saved history.')
  await a.button('Post')
  await a.has('My saved history.')
  await a.button('Account and settings')
  const id = await a.js('document.querySelector("dialog code").textContent')
  await a.button('Change passphrase')
  const next = '🖖'.repeat(1024)
  await a.fill('currentPassword', phrase)
  await a.fill('newPassword', next)
  await a.fill('repeat', next)
  await a.button('Save passphrase')
  await a.has('Passphrase changed')
  await a.button('Done')
  await a.go('/index.html')
  await a.has('Welcome back')
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.has('Couldn’t unlock this profile.')
  await a.js('document.querySelector(".toast").click()')
  await a.fill('password', next)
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
  await a.button('Start my network')
  await a.fill('name', 'Sage')
  await a.js('document.querySelector("[name=consent]").click()')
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
  await a.button('Create my network')
  await a.button('Later in Settings')
  await a.button('Link up')
  await a.packet()
  assert.ok(await a.js('!document.body.innerText.includes(secret)'))
  assert.ok(
    await a.js(
      '(async()=>{const t=await import("./protocol/transfer.js");const update=await t.readTransferText(document.querySelector("[name=mine]").value);return !JSON.stringify([...update.net.events.values()]).includes(secret)})()',
    ),
  )
  await a.clean()
})
