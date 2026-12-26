// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '../docs/app/session.js'
import { accessSummary } from '../docs/app/access-methods.js'
import {
  personal,
  versionChanges,
  exportPrivate,
  importPrivate,
  openApprovalData,
} from '../docs/app/device-state.js'
import { startPairing, grantFor } from '../docs/protocol/pairing.js'
import { revokeDevice } from '../docs/protocol/devices.js'
import { lockDevice } from '../docs/protocol/locks.js'
import { deviceName, publicDeviceName, distinctName } from '../docs/app/device-names.js'
import { canConnect, syncEnabled, setDeviceSync, hasOtherDevice } from '../docs/app/device-sync.js'
import { conversationId, openMail } from '../docs/protocol/mail.js'
import { publishAuthor } from '../docs/protocol/author.js'
import { view } from '../docs/app/views.js'
import { guideKey, replyContext } from '../docs/app/discovery.js'
import { translation } from '../docs/protocol/translations.js'
import { openSnapshot, snapshot } from '../docs/app/local.js'
async function setup() {
  const s = await Session.sample()
  const pending = await startPairing()
  const grant = await s.send(grantFor(pending))
  const secondary = { ...pending.me, id: s.user, device: pending.me.id, grant: grant.id }
  return { s, secondary }
}
test('private sync is local, checks active ownership and leaves older offline profiles offline', async () => {
  const { s, secondary } = await setup()
  const friend = s.demo.keys[1].id
  s.prefs.live = false
  s.prefs.transport.set('devices', true)
  assert.equal(syncEnabled(s.prefs), false)
  assert.equal(canConnect(s, secondary.grant), false)
  assert.equal(hasOtherDevice(s), true)
  s.prefs.live = true
  assert.equal(canConnect(s, friend), true)
  assert.equal(syncEnabled(s.prefs), true)
  s.prefs.live = false
  setDeviceSync(s.prefs, true)
  assert.equal(syncEnabled(s.prefs), true)
  assert.equal(canConnect(s, secondary.grant), true)
  assert.equal(canConnect(s, s.slot), false)
  assert.equal(canConnect(s, friend), false)
  const data = await exportPrivate(s.net, s.me, s.prefs, secondary.grant)
  const { prefs } = await importPrivate(s.net, secondary, personal(), data)
  assert.equal(syncEnabled(prefs), false)
  assert.equal(prefs.live, false)
  await s.send(revokeDevice(s.net, secondary.grant))
  assert.equal(canConnect(s, secondary.grant), false)
  assert.equal(hasOtherDevice(s), false)
  setDeviceSync(s.prefs, false)
  assert.equal(syncEnabled(s.prefs), false)
  assert.equal(s.prefs.transport.has('devices'), false)
})

test('public device numbers survive removal and active names stay distinct', async () => {
  const { s, secondary } = await setup()
  const first = secondary.grant
  const second = (await s.send(grantFor(await startPairing()))).id
  s.prefs.labels.set(first, 'Kitchen phone')
  assert.equal(publicDeviceName(s, s.user, first), 'Linked device 1')
  assert.equal(deviceName(s, first), 'Kitchen phone')
  assert.equal(deviceName(s, second), 'Linked device 2')
  assert.throws(() => distinctName(s, second, 'kitchen PHONE'), /Another device/)
  assert.throws(() => distinctName(s, null, 'Original device'), /Another device/)
  assert.throws(() => distinctName(s, s.user, 'Linked device 2'), /numbers/)
  await s.send(revokeDevice(s.net, first))
  distinctName(s, second, 'Kitchen phone')
  assert.equal(deviceName(s, second), 'Linked device 2')
  assert.equal(publicDeviceName(s, s.demo.keys[1].id, second), 'Unknown device')
})
test('a private update can show receipt independently of a change in sign-in settings', async () => {
  const { s, secondary } = await setup()
  const slot = secondary.grant
  const before = s.net.copy()
  const lock = await s.send(lockDevice(s.net, s.me, slot))
  const send = (revision, minutes) =>
    exportPrivate(s.net, secondary, personal(), s.user, false, null, {
      revision,
      minutes,
      methods: [],
    })
  const data = await send(2, 15)
  const merge = (prefs, packet, source) => importPrivate(s.net, s.me, prefs, packet, slot, source)
  const report = (prefs) => prefs.unlockReports.get(slot)
  const a = await merge(personal(), data, before)
  assert.deepEqual(report(a.prefs).requests, [])
  const b = await merge(a.prefs, data, s.net)
  assert.deepEqual(report(b.prefs).requests, [lock.id])
  assert.equal(report(b.prefs).received, report(a.prefs).received)
  assert.equal((await merge(b.prefs, data, s.net)).changes, 0)
  const c = await merge(b.prefs, await send(1, 1), before)
  assert.deepEqual(report(c.prefs), report(b.prefs))
  assert.equal((await merge(c.prefs, await send(2, 5), before)).changes, 0)
  const newer = await merge(c.prefs, await send(3, 5), s.net)
  assert.equal(report(newer.prefs).minutes, 5)
  assert.deepEqual(report(newer.prefs).requests, [lock.id])
  await assert.rejects(
    merge(
      b.prefs,
      JSON.stringify({
        ...JSON.parse(data),
        access: { ...JSON.parse(data).access, requests: [lock.id] },
      }),
      s.net,
    ),
  )
})
test('a private sign-in report describes the other device without transferring its login', async () => {
  const { s, secondary } = await setup()
  const source = { sessionMode: 'stay', idleMinutes: 120, loginId: 'local only', unlockRevision: 2 }
  const access = accessSummary(source)
  assert.deepEqual(access, { revision: 2, minutes: 120, mode: 'stay', methods: [] })
  const send = (report) => exportPrivate(s.net, secondary, personal(), s.user, false, null, report)
  const packet = await send(access)
  assert.equal(JSON.parse(packet).format, '302.private/6')
  const receive = (value) => importPrivate(s.net, s.me, personal(), value, secondary.grant)
  const { prefs } = await receive(packet)
  assert.equal(prefs.unlockReports.get(secondary.grant).mode, 'stay')
  assert.equal(prefs.transport.size, 0)
  assert.equal(JSON.parse(await send(accessSummary({ idleMinutes: 15 }))).format, '302.private/4')
  for (const extra of [
    { loginId: 'foreign' },
    { mode: 'unknown' },
    { minutes: -1 },
    { minutes: 999 },
  ])
    await assert.rejects(receive(await send({ ...access, ...extra })), /incomplete/)
  await assert.rejects(receive(packet.replace('302.private/6', '302.private/5')), /incomplete/)
})

test('unrelated preferences merge, changes converge and old receipts cannot undo deletion', async () => {
  const { s, secondary } = await setup()
  const a = personal(),
    b = personal()
  const first = s.demo.keys[1].id,
    second = s.demo.keys[2].id
  a.muted.add(first)
  a.pinnedTools.add(first)
  a.watching.add(first)
  a.seenActivity.add(second)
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
  assert.deepEqual(bb.pinnedTools, new Set([first]))
  assert.deepEqual(bb.watching, new Set([first]))
  assert.deepEqual(bb.seenActivity, new Set([second]))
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
test('saved topics and places sync privately by label, including slashes, accents and deletions', async () => {
  const { s, secondary } = await setup()
  const item = { kind: 'place', name: 'A / B 100% Café' }
  const key = guideKey(item.kind, item.name)
  assert.equal(key, guideKey('place', '  A /  b 100% Cafe\u0301 '))
  assert.notEqual(key, guideKey('topic', item.name))
  assert.notEqual(key, guideKey('place', 'A %2F B 100% Café'))
  assert.ok(!key.includes('/'))
  const before = s.net.tip
  await s.changePreferences((prefs) => prefs.guides.set(key, item))
  const raw = await exportPrivate(s.net, s.me, s.prefs, secondary.grant)
  const saved = (await importPrivate(s.net, secondary, personal(), raw)).prefs
  assert.deepEqual(saved.guides.get(key), item)
  assert.equal(before, s.net.tip)
  assert.ok(!JSON.stringify(await s.packet()).includes(item.name))
  const updated = personal(saved)
  updated.guides.delete(key)
  versionChanges(saved, updated, secondary)
  const removed = await exportPrivate(s.net, secondary, updated, s.user)
  const result = (await importPrivate(s.net, s.me, s.prefs, removed)).prefs
  assert.equal(result.guides.size, 0)
  assert.equal((await importPrivate(s.net, s.me, result, raw)).prefs.guides.size, 0)
  for (const value of [
    { ...item, kind: 'topic' },
    { ...item, extra: true },
    { ...item, name: 'Wrong' },
  ]) {
    const invalid = JSON.stringify({
      ...JSON.parse(raw),
      entries: [['guides', key, value, 2, s.user]],
    })
    await assert.rejects(importPrivate(s.net, secondary, saved, invalid))
  }
})
test('a translated reply cannot surface a hidden discussion, a muted writer or a withdrawn version', async () => {
  const s = await Session.sample()
  const [result] = view(s).results('Network', 'picnic area')
  const context = replyContext(view(s), result.post, result.reply.id)
  const author = s.demo.keys[4]
  const item = await s.send(
    translation.event({
      type: 'version',
      target: result.reply.id,
      language: 'fr',
      text: 'Oui, à quelques pas en amont du coin pique-nique.',
    }),
    author,
  )
  const find = () => view(s).results('Search', 'quelques  pas')
  assert.equal(find()[0].versions[0].id, item.id)
  for (const [field, value] of [
    ['hidden', context.parent.id],
    ['hidden', result.reply.id],
    ['hidden', result.post.id],
    ['muted', author.id],
    ['muted', result.reply.author],
  ]) {
    await s.toggle(field, value)
    assert.deepEqual(find(), [])
    await s.toggle(field, value)
    assert.equal(find().length, 1)
  }
  await s.send(translation.event({ type: 'withdraw', version: item.id }), author)
  assert.deepEqual(find(), [])
})
test('search finds only reachable visible replies and groups matching place labels within the network', async () => {
  const s = await Session.sample()
  const [result] = view(s).results('Network', 'picnic  area')
  assert.equal(result.reply.body.text, 'Yes! Just a short walk upstream from the picnic area.')
  const context = replyContext(view(s), result.post, result.reply.id)
  assert.equal(context.parent.body.parent, result.post.id)
  for (const [field, value] of [
    ['hidden', context.parent.id],
    ['muted', context.parent.author],
    ['hidden', result.post.id],
  ]) {
    await s.toggle(field, value)
    assert.deepEqual(view(s).results('Network', 'picnic area'), [])
    await s.toggle(field, value)
  }
  await s.toggle('following', s.demo.keys[11].id)
  assert.equal(view(s).results('Search', 'first ferry').length, 1)
  assert.equal(view(s).guides.has(guideKey('topic', 'Transit')), false)
  const first = await s.send({
    type: 'post',
    topic: 'coffee',
    place: 'café   3',
    text: 'Morning sunshine',
  })
  const second = await s.send({
    type: 'post',
    topic: ' Coffee ',
    place: ' Café 3 ',
    text: 'Evening concerts',
  })
  const group = view(s).guides.get(guideKey('place', 'Cafe\u0301 3'))
  assert.deepEqual(new Set(group.posts.map((e) => e.id)), new Set([first.id, second.id]))
  assert.equal(group.authors.size, 1)
  assert.ok(view(s).guides.get(guideKey('topic', 'Coffee')).posts.length >= 3)
})
test('writer pages sync privately and unfollowing removes a saved edition on both devices', async () => {
  const { s, secondary } = await setup()
  const writer = await Session.sample()
  const post = await writer.send({
    type: 'post',
    text: 'Lanterns by the river',
    topic: 'Art',
    place: 'North',
  })
  const page = await publishAuthor(writer.net, writer.me, [post.id])
  const id = page.author
  const url = 'https://example.org/writer.json'
  const before = s.net.events.size
  await s.saveAuthor(page, url)
  assert.equal(view(s).feed('Network', 'Lanterns').length, 0)
  assert.equal(view(s).feed('Following', 'Lanterns')[0].id, page.posts[0].id)
  assert.equal(s.net.events.size, before)
  assert.equal(s.net.people.has(id), false)
  assert.equal(s.canTalk(id), false)
  assert.equal(JSON.stringify(await s.packet()).includes(id), false)
  const local = await snapshot(s.me, s.net, s.state())
  const restored = await openSnapshot(s.me, local)
  assert.deepEqual(restored.state.cards, [[id, page]])
  assert.deepEqual(restored.state.sources, [[id, url]])
  const left = await exportPrivate(s.net, s.me, s.prefs, secondary.grant)
  assert.ok(!left.includes(url))
  const merge = (prefs, data) => importPrivate(s.net, secondary, prefs, data)
  const remote = (await merge(personal(), left)).prefs
  assert.deepEqual(remote.cards.get(id), page)
  assert.equal(remote.sources.size, 0)
  assert.equal((await merge(remote, left)).changes, 0)
  await assert.rejects(merge(personal(), left.replace('Lanterns', 'Flags')))
  await assert.rejects(
    openSnapshot(
      s.me,
      await snapshot(s.me, s.net, {
        ...s.state(),
        cards: [[id, { ...page, posts: [] }]],
      }),
    ),
  )
  const second = await publishAuthor(writer.net, writer.me, [], page.issued + 1)
  await s.saveAuthor(second, url, true)
  await assert.rejects(s.saveAuthor(page, url, true), /newer/)
  assert.equal(view(s).feed('Following', 'Lanterns').length, 0)
  await s.toggle('following', id)
  assert.equal(s.person(id), undefined)
  assert.equal(s.prefs.sources.has(id), false)
  const edited = await exportPrivate(s.net, s.me, s.prefs, secondary.grant)
  const after = (await merge(remote, edited)).prefs
  assert.equal(after.cards.has(id), false)
  assert.equal(after.following.has(id), false)
  assert.equal((await merge(after, left)).changes, 0)
  await assert.rejects(s.saveAuthor(second, url, true), /changed/)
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

test('check-ins follow the exact report version and sync privately, including the preview preference', async () => {
  const { s, secondary } = await setup()
  const [_, a, b, subject] = s.demo.keys
  const send = (who, reason) => s.send({ type: 'report', to: subject.id, reason }, who)
  const first = await send(a, 'Spam')
  await send(b, 'Harassment')
  assert.equal(view(s).pending.get(subject.id).length, 2)
  await s.changePreferences((prefs) => prefs.options.set('pauseReports', 2))
  assert.equal(view(s).pause(subject.id), false)
  const same = await send(b, 'Spam')
  assert.equal(view(s).pause(subject.id), true)
  const until = Date.now() + 100000
  const before = s.net.tip
  await s.changePreferences((prefs) => {
    prefs.reviewed.add(first.id)
    prefs.reviewed.add(same.id)
    prefs.reminders.set(a.id, until)
  })
  assert.equal(s.net.tip, before)
  assert.equal(view(s).pause(subject.id), false)
  assert.equal(view(s).pending.has(subject.id), false)
  const update = await exportPrivate(s.net, s.me, s.prefs, secondary.grant)
  const { prefs } = await importPrivate(s.net, secondary, personal(), update)
  assert.equal(prefs.options.get('pauseReports'), 2)
  assert.equal(prefs.reminders.get(a.id), until)
  assert.deepEqual(prefs.reviewed, s.prefs.reviewed)
  await send(a, null)
  assert.equal(view(s).pending.has(subject.id), false)
  const newer = await send(a, 'Spam')
  assert.deepEqual(
    view(s)
      .pending.get(subject.id)
      .map((r) => r.id),
    [newer.id],
  )
  assert.ok(!JSON.stringify(await s.packet()).includes('pauseReports'))
})

test('only an approval may suggest a service, never a preference update', async () => {
  const { s, secondary } = await setup()
  const service = { origin: 'https://group.example.org', restricted: true }
  const raw = await exportPrivate(s.net, s.me, s.prefs, secondary.grant, false, service)
  const plain = await exportPrivate(s.net, s.me, s.prefs, secondary.grant, false)
  assert.deepEqual(openApprovalData(plain), { applicationData: plain, service: null })
  assert.deepEqual(openApprovalData(raw), { applicationData: plain, service })
  await assert.rejects(importPrivate(s.net, secondary, personal(), raw))
  const { prefs } = await importPrivate(
    s.net,
    secondary,
    personal(),
    openApprovalData(raw).applicationData,
  )
  assert.equal(prefs.transport.size, 0)
  const parsed = JSON.parse(raw)
  for (const change of [
    { origin: 'https://group.example.org/path' },
    { origin: 'https://group.example.org/?more' },
    { origin: 'https://group.example.org#invite' },
    { origin: 'http://group.example.org' },
    { origin: 'https://name@group.example.org' },
    { restricted: 0 },
    { token: 'not a field' },
  ]) {
    const bad = { ...service, ...change }
    assert.throws(() => openApprovalData(JSON.stringify({ ...parsed, service: bad })))
    await assert.rejects(exportPrivate(s.net, s.me, s.prefs, secondary.grant, false, bad))
  }
  assert.throws(() => openApprovalData(JSON.stringify({ ...parsed, verification: true })))
  await assert.rejects(s.privateUpdate(secondary.grant, { service }))
})

test('original photos sync separately, bind to the post, and drop out after removal', async () => {
  const { describePublicContent } = await import('../docs/protocol/content.js')
  const { s, secondary } = await setup()
  const file = Buffer.alloc(70000, 3)
  file.set([255, 216, 255])
  const image = 'data:image/jpeg;base64,' + file.toString('base64')
  const offer = {
    type: 'app',
    namespace: 'social.302.photo.v1',
    data: JSON.stringify(await describePublicContent(file)),
  }
  const body = {
    type: 'post',
    text: 'A garden',
    place: '',
    topic: '',
    image: 'data:image/jpeg;base64,/9j/',
  }
  await s.send(offer)
  const post = await s.send(body)
  const other = await s.send(body)
  s.prefs.photoFiles.set(post.id, image)
  const packet = await exportPrivate(
    s.net,
    s.me,
    s.prefs,
    secondary.grant,
    false,
    null,
    accessSummary({}),
  )
  const data = JSON.parse(packet)
  const receive = (payload) =>
    importPrivate(s.net, secondary, personal(), JSON.stringify(payload), s.user)
  const result = await receive(data)
  assert.ok(result.prefs.photoFiles.get(post.id) === image)
  const sent = await exportPrivate(
    s.net,
    s.me,
    s.prefs,
    secondary.grant,
    false,
    null,
    accessSummary({}),
    new Set([post.id]),
  )
  assert.equal(JSON.parse(sent).photos, undefined)
  await assert.rejects(receive({ ...data, photos: [[other.id, image]] }))
  file[12]++
  await assert.rejects(
    receive({ ...data, photos: [[post.id, 'data:image/jpeg;base64,' + file.toString('base64')]] }),
    /match/,
  )
  await s.send({ type: 'remove', parent: post.id })
  assert.equal(s.prefs.photoFiles.size, 0)
  assert.equal((await receive(data)).prefs.photoFiles.size, 0)
})
