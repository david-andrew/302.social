// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { identity } from '../docs/protocol/events.js'
import { Presence } from '../docs/app/presence.js'
globalThis.document = { hidden: false }

function session(me, peer) {
  return {
    me,
    user: me.id,
    slot: me.id,
    prefs: { transport: new Map() },
    paths: { distance: () => 1 },
    canTalk: () => true,
    net: {
      edges: new Map([[me.id, new Set([peer.id])]]),
      people: new Map([[peer.id, peer]]),
      devices: new Map(),
      forks: new Map(),
    },
  }
}

test('presence follows current paths, device visibility and the selected audience', async (t) => {
  const a = await identity(),
    b = await identity()
  const s = session(a, b)
  const status = new Presence(s, () => {})
  for (const [choice, max] of [
    ['direct', 1],
    ['off', 0],
    ['two', 2],
    ['three', 3],
    ['network', 10],
    ['unknown', 0],
  ]) {
    s.prefs.transport.set('presence', choice)
    for (const steps of [1, 2, 3, 10, undefined]) {
      s.paths.distance = () => steps
      assert.equal(status.sharing(b.id), steps <= max)
    }
  }
  s.prefs.transport.set('presence', 'network')
  s.paths.distance = () => 1
  document.hidden = true
  assert.equal(await status.proof(b.id), undefined)
  document.hidden = false
  s.locking = true
  assert.equal(await status.proof(b.id), undefined)
  s.locking = false
  s.canTalk = () => false
  assert.equal(await status.proof(b.id), undefined)
})

test('one-way status is bound to its recipient and stops on block', async (t) => {
  const a = await identity(),
    b = await identity(),
    c = await identity()
  const reader = session(b, a)
  reader.prefs.transport.set('presence', 'off')
  const mine = new Presence(reader, () => {})
  t.after(() => mine.prune(true))
  const wrong = await new Presence(session(a, c), () => {}).proof(c.id)
  await assert.rejects(mine.receive(a.id, wrong))
  assert.equal(mine.online(a.id), false)
  const proof = await new Presence(session(a, b), () => {}).proof(b.id)
  await mine.receive(a.id, proof)
  assert.equal(mine.online(a.id), true)
  reader.canTalk = () => false
  mine.prune()
  assert.equal(mine.entries.size, 0)
})
