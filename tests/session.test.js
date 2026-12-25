// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { identity } from '../docs/protocol/events.js'
import { protect, unlock, readBackup } from '../docs/app/vault.js'
import { snapshot, openSnapshot, SnapshotLimit } from '../docs/app/local.js'
import { maxBundleBytes } from '../docs/protocol/codec.js'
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

test('a block learned in an update clears the saved subscription on that device too', async () => {
  const s = await Session.sample()
  const peer = s.demo.keys[1].id
  s.prefs.following.add(peer)
  s.prefs.sources.set(peer, 'https://publisher.example/notes.json')
  const remote = s.net.copy()
  await remote.ingest(await remote.make(s.me, { type: 'cut', to: peer, block: true }))
  await s.persist(remote)
  assert.equal(s.net.blocks.has(s.user + '/' + peer), true)
  assert.equal(s.following.has(peer), false)
  assert.equal(s.prefs.sources.has(peer), false)
  assert.ok(s.prefs.versions.has('following/' + peer))
  await s.send({ type: 'cut', to: peer, block: false })
  assert.equal(s.following.has(peer), false)
})
test('failure to save a fresh relay copy pauses stale conversations until a complete durable refresh', async (t) => {
  const s = await Session.sample()
  const peer = s.demo.keys.find((k) => s.canTalk(k.id))
  const active = s.net.tip,
    remote = s.net.copy()
  const wire = await remote.make(peer, { type: 'post', text: 'Waiting', topic: '', place: '' })
  await remote.ingest(wire)
  s.demo = null
  s.vault = { relay: 'https://relay.example' }
  s.readDevice = async () => {}
  let failed = true
  s.persist = async (next) => {
    if (failed) throw new SnapshotLimit('Full')
    s.net.replace(next)
  }
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      previous: active,
      events: [wire],
      next: remote.events.size,
      tip: remote.tip,
      more: false,
    }),
  )
  await assert.rejects(s.refresh(), SnapshotLimit)
  assert.equal(s.net.tip, active)
  assert.equal(s.canTalk(peer.id), false)
  assert.equal(s.refreshIssue, 'storage')
  failed = false
  await s.refresh()
  assert.equal(s.net.tip, remote.tip)
  assert.ok(s.canTalk(peer.id))
  assert.equal(s.refreshIssue, null)
})
test('a signature is kept here when the proposed relay change cannot fit locally', async () => {
  const s = await Session.sample()
  s.demo = null
  s.vault = { relay: 'https://relay.example' }
  s.load = async () => {}
  const before = s.net.tip
  s.prefs.drafts.set('pending', { text: 'a'.repeat(maxBundleBytes) })
  s.post = () => assert.fail('No write should leave the device')
  await assert.rejects(
    s.send({ type: 'post', text: 'New entry', topic: '', place: '' }),
    SnapshotLimit,
  )
  assert.equal(s.net.tip, before)
})

test('a reply and a vote leave a thread once their author can no longer reach its writer', async () => {
  const s = await Session.sample()
  const [, friend, other] = s.demo.keys
  assert.ok(s.net.canMessage(friend.id, other.id))
  const post = await s.send({ type: 'post', text: 'A thread to test', topic: '', place: '' }, friend)
  await s.send({ type: 'reply', parent: post.id, text: 'Count me in.' }, other)
  await s.send({ type: 'vote', parent: post.id, value: 1 }, other)
  assert.equal(view(s).count(post), 1)
  assert.equal(view(s).score(post.id), 1)
  // The writer blocks the person who replied. Both stay in this reader’s network.
  await s.send({ type: 'cut', to: other.id, block: true }, friend)
  const after = view(s)
  assert.ok(after.linked(friend.id) && after.linked(other.id))
  assert.equal(after.count(post), 0)
  assert.equal(after.score(post.id), 0)
})
