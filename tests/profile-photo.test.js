// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { identity } from '../docs/protocol/events.js'
import { grantDevice, revokeDevice } from '../docs/protocol/devices.js'
import { publishAuthor } from '../docs/protocol/author.js'
import { previewShare } from '../docs/protocol/sharing.js'
import { Session } from '../docs/app/session.js'
import {
  maxPhotoBytes,
  photoUrl,
  portraitRecords,
  usualPhotoLength,
} from '../docs/app/portraits.js'
import {
  about,
  changeItems,
  ownItems,
  removePortrait,
  savePortrait,
  saveProfile,
} from '../docs/app/visibility.js'

const prefix = 'data:image/jpeg;base64,'
// Real JPEG data starts with these bytes. The records never decode the rest.
function image(fill, bytes = 600) {
  const data = Buffer.alloc(bytes, fill)
  data.set([0xff, 0xd8, 0xff])
  return prefix + data.toString('base64')
}
function session(me) {
  const s = new Session(me)
  s.demo = {}
  return s
}
const snapshot = (s, rule) => previewShare(s.net, s.user, rule)
const mine = (s) => s.shared.portraits.get(s.user)?.id
const save = (s, value, rule = 'public') =>
  savePortrait(s, mine(s), value, rule === 'public' ? rule : snapshot(s, rule))
const copy = async (me, net) => {
  const s = session(me)
  await s.persist(net.copy())
  return s
}
async function setup() {
  const [a, b, c] = await Promise.all([identity(), identity(), identity()])
  const s = session(a)
  for (const [i, p] of [a, b, c].entries())
    await s.send({ type: 'profile', name: 'Person ' + i, bio: '', box: p.box }, p)
  await s.meet(b.id, a)
  await s.meet(a.id, b)
  return { s, a, b, c }
}
async function linked(s) {
  const key = await identity()
  const event = await s.send(grantDevice(key.id, key.box))
  return { ...key, id: s.user, device: key.id, grant: event.id }
}
test('a public photo is set, replaced and removed for everyone, including people outside the network', async () => {
  const { s, a, b, c } = await setup()
  const views = async () => {
    const people = [await copy(b, s.net), await copy(c, s.net)]
    return [s, ...people].map((r) => r.picture(a.id))
  }
  assert.deepEqual(await views(), [undefined, undefined, undefined])
  for (const fill of [1, 2]) {
    await save(s, image(fill))
    assert.deepEqual(await views(), Array(3).fill(image(fill)))
  }
  await removePortrait(s, mine(s))
  assert.deepEqual(await views(), [undefined, undefined, undefined])
  await save(s, image(3))
  assert.equal(s.picture(a.id), image(3))
  await assert.rejects(savePortrait(s, 'an earlier photo', image(4), 'public'), /photo changed/)
  const other = await copy(b, s.net)
  await other.send({ type: 'cut', to: a.id, block: true })
  assert.equal(other.picture(a.id), undefined)
})

test('a photo keeps to a small number of bounded records', async () => {
  const { s, a } = await setup()
  const usual = image(5, 8988)
  assert.equal(usual.length, usualPhotoLength)
  assert.equal(portraitRecords(s.net, a.id, { image: usual }).length, 3)
  for (const size of [3, 2849, 2850, 2851, 2853, 2856, 5919, 8987, 8988, 8989, maxPhotoBytes]) {
    const value = image(7, size)
    const records = portraitRecords(s.net, a.id, { image: value })
    assert.ok(records.every((r) => r.data.length <= 4096))
    await save(s, value)
    assert.equal(s.picture(a.id), value, size + ' bytes')
  }
  for (const bad of [
    image(1, maxPhotoBytes + 1),
    'data:image/png;base64,/9j/AAAA',
    'data:image/svg+xml;base64,/9j/AAAA',
    prefix + 'AAAA',
    prefix + '/9j/"AAA',
    'https://example.org/a.jpg',
  ]) {
    assert.equal(photoUrl(bad), false)
    await assert.rejects(save(s, bad))
  }
})

test('incomplete, reordered or malformed photo records show the initial instead', async () => {
  const { s, a, b } = await setup()
  const value = image(6, 8000)
  const [first, second, last] = portraitRecords(s.net, a.id, { image: value })
  await s.send(first)
  await s.send({ type: 'post', text: 'In between', topic: '', place: '' })
  await s.send(second)
  await s.send(last)
  assert.equal(s.picture(a.id), undefined)
  assert.equal((await copy(b, s.net)).picture(a.id), undefined)
  await save(s, image(8))
  await s.send({ ...last, data: '{"revision":99,"parts":1,"tail":"<svg>"}' })
  assert.equal(s.picture(a.id), image(8))
})

test('a restricted photo reaches only its readers and moves with Privacy', async () => {
  const { s, a, b, c } = await setup()
  await save(s, image(1))
  await save(s, image(2), 'direct')
  const seen = async () =>
    Promise.all([b, c].map(async (p) => (await copy(p, s.net)).picture(a.id)))
  assert.deepEqual(await seen(), [image(2), undefined])
  assert.ok(!JSON.stringify([...s.net.events.values()]).includes(image(2).slice(40, 200)))
  let [item] = (await ownItems(s)).filter((e) => e.value.kind === 'portrait')
  assert.equal(item.rule, 'direct')
  await changeItems(s, [item], 'public')
  assert.deepEqual(await seen(), [image(2), image(2)])
  ;[item] = (await ownItems(s)).filter((e) => e.value.kind === 'portrait')
  await changeItems(s, [item], snapshot(s, 'self'))
  assert.deepEqual(await seen(), [undefined, undefined])
  assert.equal(s.picture(a.id), image(2))
  await save(s, image(3), 'direct')
  await save(s, image(4), 'direct')
  assert.deepEqual(await seen(), [image(4), undefined])
  // A pause hides the item for others without retiring it.
  ;[item] = (await ownItems(s)).filter((e) => e.value.kind === 'portrait')
  await changeItems(s, [item], null, 3600000)
  assert.deepEqual(await seen(), [undefined, undefined])
  assert.equal(s.picture(a.id), image(4))
  await removePortrait(s, mine(s))
  assert.equal(s.picture(a.id), undefined)
  assert.deepEqual(await seen(), [undefined, undefined])
})

test('two devices that change the photo apart agree with every viewer in any order', async () => {
  const { s, a, b, c } = await setup()
  const second = await linked(s)
  await save(s, image(1), 'direct')
  // A linked device can't edit the name or bio, but it can set the photo.
  const start = await copy(second, s.net)
  await assert.rejects(saveProfile(start, about(start, a.id), 'New name', '', 'public'))
  const set = (value, rule) => (r) => save(r, value, rule)
  const remove = (r) => removePortrait(r, mine(r))
  const cases = [
    [[set(image(2))], [set(image(3))]],
    [[set(image(2))], [remove]],
    [[remove], [set(image(3), 'direct')]],
    [[set(image(2), 'direct')], [set(image(3), 'self')]],
    [[set(image(2), 'direct')], [set(image(3))]],
    [[set(image(2)), set(image(4))], [remove]],
  ]
  for (const [index, [left, right]] of cases.entries()) {
    const one = await copy(a, s.net)
    const two = await copy(second, s.net)
    for (const change of left) await change(one)
    for (const change of right) await change(two)
    const own = new Set(s.net.events.keys())
    const events = new Map([...one.net.events, ...two.net.events])
    const extra = [...events.values()].filter((e) => !own.has(e.id))
    const results = []
    // Each device keeps its own order. Either one's records can arrive first.
    for (const version of [1, 2]) {
      const net = s.net.copy()
      const first = (e) => Number(e.v === version)
      for (const { id, ...wire } of [...extra].sort((x, y) => first(y) - first(x)))
        await net.replay(wire)
      const views = []
      for (const viewer of [a, second, b, c]) views.push((await copy(viewer, net)).picture(a.id))
      results.push(views)
    }
    assert.deepEqual(results[0], results[1], 'case ' + index)
    const [mineView, secondView, friend, stranger] = results[0]
    assert.equal(mineView, secondView)
    // Someone either sees the photo the owner sees, or no photo at all.
    for (const view of [friend, stranger]) assert.ok(view === undefined || view === mineView)
    if (index === 1 || index === 2) assert.equal(mineView, undefined)
    if (index === 5) assert.equal(mineView, image(4))
  }
})

test('a photo set on a linked device stays after that device is removed', async () => {
  const { s, a, b } = await setup()
  const second = await linked(s)
  const phone = await copy(second, s.net)
  await save(phone, image(9))
  const back = await copy(a, phone.net)
  assert.equal(back.picture(a.id), image(9))
  await back.send(revokeDevice(back.net, second.grant))
  assert.equal((await copy(b, back.net)).picture(a.id), image(9))
})

test('signup accepts a photo as one of the first public entries and a writer page leaves it out', async () => {
  const me = await identity()
  const s = new Session(me, { browser: true })
  await s.net.ingest(await s.net.make(me, { type: 'profile', name: 'Ada', bio: '', box: me.box }))
  for (const record of portraitRecords(s.net, me.id, { image: image(1, 8000) }))
    await s.net.ingest(await s.net.make(me, record))
  assert.equal(s.canJoinInvitation, true)
  const page = await publishAuthor(s.net, me, [])
  assert.deepEqual(Object.keys(page.profile).sort(), ['bio', 'kind', 'name'])
  await s.net.ingest(
    await s.net.make(me, { type: 'app', namespace: 'social.302.other.v1', data: '{}' }),
  )
  assert.equal(s.canJoinInvitation, false)
})
