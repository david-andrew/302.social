// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '../docs/app/session.js'
import { personal, versionChanges, exportPrivate, importPrivate } from '../docs/app/device-state.js'
import { startPairing, grantFor } from '../docs/protocol/pairing.js'
import { conversationId, openMail } from '../docs/protocol/mail.js'
async function setup() {
  const s = await Session.sample()
  const pending = await startPairing()
  const grant = await s.send(grantFor(pending))
  const secondary = { ...pending.me, id: s.user, device: pending.me.id, grant: grant.id }
  return { s, secondary }
}
test('unrelated preferences merge, changes converge and old receipts cannot undo deletion', async () => {
  const { s, secondary } = await setup()
  const a = personal(),
    b = personal()
  const first = s.demo.keys[1].id,
    second = s.demo.keys[2].id
  a.muted.add(first)
  b.muted.add(second)
  a.options.set('language', 'ja')
  b.options.set('language', 'pt-BR')
  a.live = true
  versionChanges(personal(), a, s.me)
  versionChanges(personal(), b, secondary)
  const left = await exportPrivate(s.net, s.me, a, secondary.grant)
  const right = await exportPrivate(s.net, secondary, b, s.user)
  const merger = (me, prefs, raw) => importPrivate(s.net, me, prefs, raw)
  const aa = (await merger(s.me, a, right)).prefs
  const bb = (await merger(secondary, b, left)).prefs
  assert.equal(aa.live, true)
  assert.equal(bb.live, false)
  assert.deepEqual(aa.muted, new Set([first, second]))
  assert.deepEqual(aa.muted, bb.muted)
  assert.deepEqual(aa.options, bb.options)
  const remove = personal(bb)
  remove.muted.delete(first)
  versionChanges(bb, remove, secondary)
  const newer = await exportPrivate(s.net, secondary, remove, s.user)
  const result = await merger(s.me, aa, newer)
  assert.equal(result.changes, 1)
  assert.equal((await merger(s.me, result.prefs, left)).changes, 0)
  for (const entries of [
    [['live', 'network', true, 1, s.user]],
    [['options', 'server', 'https://example.com', 1, s.user]],
    [['muted', second, false, 2, s.user]],
    [['muted', second, true, 2, first]],
    [
      ['muted', first, true, 3, s.user],
      ['muted', first, null, 4, s.user],
    ],
  ])
    await assert.rejects(
      merger(s.me, result.prefs, JSON.stringify({ ...JSON.parse(left), entries })),
    )
  assert.deepEqual(result.prefs.muted, new Set([second]))
})
test('older content keys are optional, per message, and distinct from account credentials', async () => {
  const s = await Session.sample()
  const friend = s.demo.keys[1].id
  const e = await s.message(friend, 'A note for the other machine')
  const pending = await startPairing()
  const grant = await s.send(grantFor(pending))
  const me = { ...pending.me, id: s.user, device: pending.me.id, grant: grant.id }
  s.prefs.drafts.set(conversationId([s.user, friend]), {
    mode: 'letter',
    subject: 'Weekend',
    text: 'Draft',
    reply: null,
    group: '',
  })
  const omitted = await exportPrivate(s.net, s.me, s.prefs, grant.id, false)
  assert.equal(JSON.parse(omitted).keys.length, 0)
  await assert.rejects(openMail(s.net, me, e))
  const raw = await exportPrivate(s.net, s.me, s.prefs, grant.id)
  assert.ok(
    !raw.includes(s.me.signKey) && !raw.includes(s.me.boxKey) && !raw.includes('A note for'),
  )
  const { prefs } = await importPrivate(s.net, me, personal(), raw)
  assert.deepEqual(prefs.drafts, s.prefs.drafts)
  const eligible = [...s.net.activeEvents()].filter(
    (x) => x.body.type === 'mail' && x.body.members.includes(s.user),
  )
  assert.deepEqual(new Set(prefs.historyKeys.keys()), new Set(eligible.map((x) => x.id)))
  assert.equal(new Set(prefs.historyKeys.values()).size, eligible.length)
  assert.equal(
    (await openMail(s.net, me, e, prefs.historyKeys.get(e.id))).text,
    'A note for the other machine',
  )
})
