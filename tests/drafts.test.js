// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '../docs/app/session.js'
import { personal, exportPrivate, importPrivate, versionChanges } from '../docs/app/device-state.js'
import { draftRows, draftChoices, editDraft, privateStamp } from '../docs/app/drafts.js'
import { blankDraft } from '../docs/app/conversations.js'
import { startPairing, grantFor } from '../docs/protocol/pairing.js'
import { conversationId } from '../docs/protocol/mail.js'

async function setup() {
  const s = await Session.sample()
  const pair = async () => {
    const req = await startPairing()
    const grant = await s.send(grantFor(req))
    return { ...req.me, id: s.user, device: req.me.id, grant: grant.id }
  }
  const a = s.me,
    b = await pair(),
    c = await pair()
  const members = [s.user, s.demo.keys[1].id]
  const key = conversationId(members)
  const rows = (p) => draftRows(p, key, s.user)
  const choices = (p) =>
    draftChoices(rows(p))
      .map((r) => r[2]?.text ?? 'deleted')
      .sort()
  const file = (who, prefs) => exportPrivate(s.net, who, prefs, who === a ? b.grant : a.id, false)
  const accept = (who, prefs, data) => importPrivate(s.net, who, prefs, data)
  const write = (who, prefs, text, base) =>
    editDraft(prefs, key, who, text === null ? null : { ...blankDraft(), text }, base)
  return { s, a, b, c, accept, file, key, members, choices, rows, write }
}

test('paired devices retain independent drafts, resolve explicitly and converge under delayed updates', async () => {
  const { s, a, b, c, file, accept, write, rows, choices, key, members } = await setup()
  const left = personal(),
    right = personal(),
    third = personal()
  write(a, left, 'first line')
  const first = await file(a, left)
  assert.equal(JSON.parse(first).format, '302.private/1')
  const base = (await accept(b, right, first)).prefs
  write(b, base, 'short edit')
  const second = await file(b, base)
  assert.equal(JSON.parse(second).format, '302.private/2')
  const sequential = (await accept(a, left, second)).prefs
  assert.deepEqual(choices(sequential), ['short edit'])
  assert.equal((await accept(a, sequential, first)).changes, 0)
  write(a, left, 'longer edit')
  write(a, left, 'much longer edit')
  write(c, third, 'third version')
  const lf = await file(a, left),
    rf = await file(b, base),
    tf = await file(c, third)
  const files = [lf, rf, tf]
  let expected
  for (const order of [
    [0, 1, 2],
    [1, 2, 0],
    [2, 0, 1],
    [0, 2, 1],
    [2, 1, 0],
    [1, 0, 2],
  ]) {
    let p = personal()
    for (const i of order) p = (await accept(a, p, files[i])).prefs
    assert.deepEqual(choices(p), ['much longer edit', 'short edit', 'third version'])
    assert.deepEqual(rows(p), (expected ??= rows(p)))
    for (const data of files) assert.equal((await accept(a, p, data)).changes, 0)
  }
  const merged = (await accept(a, left, rf)).prefs
  s.prefs = merged
  await assert.rejects(
    s.mail(members, { mode: 'message', text: 'unreviewed' }, undefined, rows(left)),
    /changed/,
  )
  await assert.rejects(
    s.mail(members, { mode: 'message', text: 'unreviewed' }, undefined, rows(merged)),
    /Choose a draft/,
  )
  assert.ok(!JSON.stringify(await s.packet()).includes('longer edit'))
  assert.ok(!privateStamp(merged).includes('edit'))
  const joined = (await accept(a, merged, tf)).prefs
  write(a, joined, 'agreed version')
  assert.deepEqual(choices(joined), ['agreed version'])
  const result = await file(a, joined)
  const updated = (await accept(b, base, result)).prefs
  assert.deepEqual(updated.drafts.get(key).text, 'agreed version')
  for (const data of files) assert.equal((await accept(b, updated, data)).changes, 0)
  write(b, updated, null)
  const deletion = await file(b, updated)
  const cleared = (await accept(a, joined, deletion)).prefs
  assert.equal(cleared.drafts.has(key), false)
  for (const data of [first, second, ...files, result])
    assert.equal((await accept(a, cleared, data)).changes, 0)
})

test('edits arriving mid-save or alongside a deletion remain visible, and identical edits agree', async () => {
  const { a, b, file, accept, write, rows, choices, key } = await setup()
  const left = personal(),
    right = personal()
  write(a, left, 'first')
  const current = (await accept(b, right, await file(a, left))).prefs
  const held = rows(current)
  write(a, left, null)
  const latest = (await accept(b, current, await file(a, left))).prefs
  write(b, latest, 'still needed', held)
  assert.deepEqual(choices(latest), ['deleted', 'still needed'])
  assert.equal(latest.drafts.get(key).text, 'still needed')
  const again = (await accept(a, left, await file(b, latest))).prefs
  assert.deepEqual(rows(again), rows(latest))
  write(a, again, 'same text')
  write(b, latest, 'same text')
  const agreed = (await accept(a, again, await file(b, latest))).prefs
  assert.deepEqual(choices(agreed), ['same text'])
  const anotherTab = rows(agreed)
  write(a, agreed, 'newer tab')
  assert.throws(() => write(a, agreed, 'older tab', anotherTab), /another tab/)
  const byPrefs = personal()
  byPrefs.drafts.set(key, { ...blankDraft(), text: 'from preferences' })
  versionChanges(personal(), byPrefs, a)
  assert.deepEqual(choices(byPrefs), ['from preferences'])
  const after = personal(byPrefs)
  after.drafts.delete(key)
  versionChanges(byPrefs, after, a)
  assert.deepEqual(choices(after), ['deleted'])
})

test('private draft histories validate slots, revision shapes, content and deletion context', async () => {
  const { s, a, b, c, file, accept, write, key } = await setup()
  const prefs = personal()
  write(a, prefs, 'here')
  const old = JSON.parse(await file(a, prefs))
  const entry = old.entries.find((r) => r[0] === 'drafts')
  const send = (row, format = '302.private/2') =>
    accept(b, prefs, JSON.stringify({ format, entries: [row], keys: [] }))
  for (const invalid of [
    [],
    [[]],
    [[a.id, 1]],
    [[b.grant, -1]],
    [[b.grant, 1, {}]],
    [[b.grant, 1, null, 1]],
    [
      [b.grant, 2],
      [b.grant, 1],
    ],
    [[s.demo.keys[1].id, 1]],
    [[b.grant, 1, { ...entry[2], url: 'https://example.org' }]],
  ])
    await assert.rejects(send([...entry, invalid]))
  await assert.rejects(send([...entry, [[c.grant, 0]]], '302.private/1'))
  await assert.rejects(send(['drafts', key, { ...entry[2], text: 'other' }, 1, a.id]))
  await assert.rejects(send(['read', key, 100, 2, b.grant, [[c.grant, 1]]]))
  assert.equal(prefs.drafts.get(key).text, 'here')
})

const writing = (text) => ({ text, topic: 'Places', place: 'The quay', photo: false, alt: '' })
test('posts and replies use exact private addresses and clear with their signed publication', async () => {
  const { s, a, b, file, accept } = await setup()
  const key = 'post.' + b.grant
  const target = await s.send({ type: 'post', text: 'One place', topic: '', place: '' })
  const second = await s.send({ type: 'reply', parent: target.id, text: 'Under here' })
  const root = 'reply.' + target.id,
    reply = 'reply.' + second.id
  await s.changePreferences((p) => {
    editDraft(p, key, a, writing('Work in progress'))
    editDraft(p, root, a, { text: 'Root words' })
    editDraft(p, reply, a, { text: 'A different response' })
  })
  const shared = await file(a, s.prefs)
  assert.equal(JSON.parse(shared).format, '302.private/3')
  const prior = (await accept(b, personal(), shared)).prefs
  assert.deepEqual(prior.drafts, s.prefs.drafts)
  const base = draftRows(s.prefs, reply, a.id)
  const count = s.net.events.size
  await assert.rejects(
    s.send({ type: 'reply', parent: target.id, text: 'Wrong' }, a, { key: reply, base }),
    /which draft/,
  )
  assert.equal(s.net.events.size, count)
  const written = await s.send(
    { type: 'reply', parent: second.id, text: 'A different response' },
    a,
    { key: reply, base },
  )
  assert.equal(s.net.events.size, count + 1)
  assert.equal(s.net.events.get(written.id).body.parent, second.id)
  assert.equal(s.prefs.drafts.has(reply), false)
  assert.equal(s.prefs.drafts.get(root).text, 'Root words')
  assert.equal(s.prefs.drafts.get(key).text, 'Work in progress')
  await assert.rejects(s.send(written.body, a, { key: reply, base }), /draft changed/)
  const next = (await accept(b, prior, await file(a, s.prefs))).prefs
  assert.equal(next.drafts.has(reply), false)
  assert.equal((await accept(b, next, shared)).prefs.drafts.has(reply), false)
})

test('two unpublished versions must be resolved, and a fork never authorizes publication', async () => {
  const { s, a, b, file, accept } = await setup()
  const key = 'post.' + b.grant
  editDraft(s.prefs, key, a, writing('First'))
  const other = (await accept(b, personal(), await file(a, s.prefs))).prefs
  const old = draftRows(s.prefs, key, a.id)
  editDraft(s.prefs, key, a, writing('A revised'))
  editDraft(other, key, b, writing('B revised'))
  s.prefs = (await accept(a, s.prefs, await file(b, other))).prefs
  const rows = draftRows(s.prefs, key, a.id)
  const count = s.net.events.size
  const body = { type: 'post', text: 'A revised', topic: 'Places', place: 'The quay' }
  await assert.rejects(s.send(body, a, { key, base: old }), /draft changed/)
  await assert.rejects(s.send(body, a, { key, base: rows }), /Choose a draft/)
  assert.equal(s.net.events.size, count)
  const resolved = editDraft(s.prefs, key, a, writing('A revised'), rows)
  await s.send(body, a, { key, base: resolved })
  assert.equal(s.prefs.drafts.has(key), false)
  assert.equal(s.net.events.size, count + 1)
})

test('private writing rejects photos, mixed draft types and unrecognized reply targets', async () => {
  const { a, b, accept } = await setup()
  const bad = (key, value, format = '302.private/3') =>
    assert.rejects(
      accept(
        b,
        personal(),
        JSON.stringify({ format, entries: [['drafts', key, value, 1, a.id]], keys: [] }),
      ),
      /private data/,
    )
  const key = 'post.' + b.grant
  await bad(key, writing('new'), '302.private/1')
  await bad(key, writing('new'), '302.private/2')
  await bad(key, { ...writing('new'), image: 'anything' })
  await bad(key, { ...writing('new'), photo: 'yes' })
  await bad(key, writing('x'.repeat(4001)))
  await bad(key, { ...blankDraft(), text: 'a message' })
  await bad('post.bad', writing('new'))
  await bad('reply.' + b.grant, { text: 'a device is not a parent' })
  await bad('reply.' + a.id, null)
})
