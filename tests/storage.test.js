// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict'
import test from 'node:test'
import { Session } from '../docs/app/session.js'
import { snapshot } from '../docs/app/local.js'
import { personal, privateChanges, exportPrivate } from '../docs/app/device-state.js'
import { maxBatch, maxBundleBytes, utf } from '../docs/protocol/codec.js'
import { wireOf } from '../docs/protocol/network.js'
import { usage, backupStatus, rememberBackup } from '../docs/app/storage.js'

test('stored byte counts cover all three base64 remainders, large code points and both exchange boundaries', async () => {
  const s = await Session.sample()
  for (const text of ['🖖', '🖖a', '🖖aa']) {
    const state = { ...s.state(), drafts: [['draft', text]] }
    const bytes = utf(
      JSON.stringify({ ...state, events: Array.from(s.net.events.values(), wireOf) }),
    ).length
    s.vault = { history: await snapshot(s.me, s.net, state) }
    assert.equal(usage(s).bytes, bytes)
  }
  const counts = (bytes, records) =>
    usage({
      net: { events: { size: records } },
      vault: { history: { data: { length: Math.ceil(((bytes + 16) * 4) / 3) } } },
    })
  assert.equal(counts(20, 0).near, false)
  assert.equal(counts(Math.ceil(maxBundleBytes * 0.8), 0).near, true)
  assert.equal(counts(1, maxBatch * 0.8).near, true)
  assert.equal(counts(maxBundleBytes - 1, maxBatch - 1).full, false)
  assert.equal(counts(maxBundleBytes, 0).full, true)
  assert.equal(counts(1, maxBatch).full, true)
})

test('reminders stay off the wire and distinguish changed passwords, signed changes and stale checks', async () => {
  const s = await Session.sample()
  const current = { current: true, iv: 'mark-of-checked-copy', salt: 'current-passphrase' }
  s.vault = { history: { iv: current.iv }, password: { salt: current.salt } }
  await assert.rejects(rememberBackup(s, { ...current, iv: 'old' }), /changed/)
  await assert.rejects(rememberBackup(s, { ...current, current: false }), /changed/)
  assert.equal(backupStatus(s), null)
  await rememberBackup(s, current)
  assert.equal(backupStatus(s).reason, '')
  const raw = await exportPrivate(s.net, s.me, s.prefs, null, false)
  assert.ok(
    !raw.includes('backupCheck') && !raw.includes(current.iv) && !raw.includes(current.salt),
  )
  const previous = personal(s.prefs)
  previous.backupCheck.clear()
  assert.deepEqual(privateChanges(previous, s.prefs), [])
  await s.toggle('saved', s.me.id)
  assert.match(backupStatus(s).reason, /private data/)
  await s.send({ type: 'post', text: 'One more change', place: '', topic: 'Notes' })
  assert.match(backupStatus(s).reason, /signed/)
  s.vault.password.salt = 'second'
  assert.match(backupStatus(s).reason, /passphrase/)
})
