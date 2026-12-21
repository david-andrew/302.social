// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { identity } from '../docs/protocol/events.js'
import { protect, unlock, readBackup } from '../docs/app/vault.js'
import { snapshot, openSnapshot } from '../docs/app/local.js'
import { Session, relayOrigin } from '../docs/app/session.js'
import { view } from '../docs/app/views.js'

test('encrypted backup round-trips keys and rejects a wrong passphrase', async () => {
  const me = await identity()
  const v = await protect(me, 'four words in a phrase')
  const file = JSON.stringify(v)
  assert.ok(!file.includes(me.signKey) && !file.includes(me.boxKey))
  await assert.rejects(unlock(v, 'the wrong phrase'))
  assert.deepEqual(await unlock(JSON.parse(file), 'four words in a phrase'), me)
})

test('history, follows and letter drafts are encrypted together and replay checked', async () => {
  const s = await Session.sample()
  const me = s.me
  const v = await protect(me, 'an original phrase here')
  const state = s.state()
  state.drafts = [['abc', 'the draft is private']]
  const history = await snapshot(me, s.net, state)
  const raw = JSON.stringify({ ...v, history, browser: true })
  for (const secret of [
    me.signKey,
    me.boxKey,
    'the draft is private',
    'Yosemite',
    ...[...s.following],
  ])
    assert.ok(!raw.includes(secret))
  const backup = readBackup(raw)
  assert.deepEqual((await openSnapshot(me, backup.history)).state, state)
  await assert.rejects(openSnapshot(me, { ...history, tip: me.id }))
  await assert.rejects(openSnapshot(await identity(), history))
  assert.throws(() => readBackup(JSON.stringify({ ...backup, relay: 'https://example.org' })))
  assert.throws(() => relayOrigin('http://example.org'))
  assert.throws(() => relayOrigin('https://example.org/a/b'))
  assert.equal(relayOrigin('https://example.org/'), 'https://example.org')
})

test('an outside follow includes the chosen author only and opens no conversations', async () => {
  const s = await Session.sample()
  const [author, neighbor] = s.demo.keys.slice(11)
  assert.ok(s.net.canMessage(author.id, neighbor.id))
  assert.ok(!s.canTalk(author.id))
  assert.equal(view(s).feed('Search', 'ferry').length, 0)
  await s.toggle('following', author.id)
  const a = view(s)
  assert.equal(a.feed('Following', 'ferry').length, 1)
  assert.equal(a.feed('Following', 'lemons').length, 0)
  assert.equal(a.feed('Network', 'ferry').length, 0)
  const first = a.profilePosts(author.id)[0]
  await s.send({ type: 'reply', parent: first.id, text: 'I remember that boat.' }, neighbor)
  assert.equal(view(s).count(first), 0)
  assert.equal(view(s).feed('Search', 'remember that boat').length, 0)
  await assert.rejects(s.message(author.id, 'Hello!'))
  await assert.rejects(s.send({ type: 'vote', parent: first.id, value: 1 }))
  await s.toggle('saved', first.id)
  assert.equal(view(s).feed('Saved').length, 1)
  await s.send({ type: 'cut', to: author.id, block: true })
  assert.ok(!s.following.has(author.id))
  assert.equal(view(s).feed('Saved').length, 0)
  assert.equal(view(s).profilePosts(author.id).length, 0)
})

test('a copy being restored never signs, cannot skip a last-minute change and stays locked on conflict', async () => {
  const s = await Session.sample()
  const [owner, friend] = s.demo.keys
  const post = (text) => ({ type: 'post', text, topic: '', place: '' })
  const before = s.signingHead
  s.prefs.recovery.set('restoring', before)
  const peer = s.net.copy()
  await peer.ingest(await peer.make(owner, post('Recovered')))
  assert.throws(() => s.packet(), /restoring/)
  await assert.rejects(s.send(post('Paused')), /restoring/)
  await assert.rejects(s.privateUpdate(friend.id), /restoring/)
  await assert.rejects(s.merge({ net: peer, sender: friend.id }), /Open the update/)
  const stranger = await Session.sample()
  await assert.rejects(
    s.merge({ net: stranger.net, sender: stranger.user }, undefined, true),
    /contact/,
  )
  assert.equal(s.signingHead, before)
  const other = s.net.copy()
  await s.merge({ net: peer, sender: friend.id }, undefined, true)
  assert.equal(s.prefs.recovery.get('comparison'), 'newer')
  await assert.rejects(s.finishRestore(before), /Review/)
  assert.equal(s.frozen, true)
  await other.ingest(await other.make(owner, post('Separate history')))
  await s.merge({ net: other, sender: friend.id }, undefined, true)
  assert.ok(s.net.forks.has(owner.id))
  await assert.rejects(s.finishRestore(s.signingHead), /resume signing/)
  assert.equal(s.frozen, true)
})
