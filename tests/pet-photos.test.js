// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { Network } from '../docs/protocol/network.js'
import { identity } from '../docs/protocol/events.js'
import { bonds, offerBond, acceptBond, endBond, archiveCard } from '../docs/protocol/bonds.js'
import { grantDevice, revokeDevice } from '../docs/protocol/devices.js'
import { merge } from '../docs/protocol/transfer.js'
import {
  addPhoto,
  membership,
  petPhotos,
  profileBook,
  removePhoto,
} from '../docs/app/pet-photos.js'

const photo = {
  type: 'post',
  text: 'A picture',
  place: '',
  topic: 'Pets',
  image: 'data:image/jpeg;base64,/9j/2Q==',
  alt: 'A pet',
}
async function setup() {
  const net = new Network()
  const [owner, caregiver, friend, outsider] = await Promise.all(
    Array.from({ length: 4 }, () => identity()),
  )
  const send = async (who, body, graph = net) => graph.ingest(await graph.make(who, await body))
  for (const [i, person] of [owner, caregiver, friend, outsider].entries()) {
    await send(person, { type: 'profile', name: 'Person ' + i, box: person.box, bio: '' })
  }
  for (const person of [caregiver, friend]) {
    await send(person, { type: 'meet', to: owner.id, epoch: [] })
    await send(owner, { type: 'meet', to: person.id, epoch: [] })
  }
  const create = async (kind, name) =>
    (await send(owner, bonds.event({ type: 'card', kind, name, role: 'Owner', about: '' }))).id
  const card = await create('pet', 'Dot')
  const invite = async () => {
    const offer = await send(
      owner,
      offerBond(net, owner, caregiver.id, { kind: 'member', role: 'Caregiver', card }),
    )
    await send(caregiver, acceptBond(net, caregiver, offer.id))
    return offer.id
  }
  const member = await invite()
  const album = async (viewer = owner, graph = net) =>
    (await profileBook(graph, viewer.id)).cards.get(card)
  const device = async (who) => {
    const key = await identity()
    const grant = await send(who, grantDevice(key.id, key.box))
    return { ...key, id: who.id, device: key.id, grant: grant.id }
  }
  return {
    net,
    owner,
    caregiver,
    friend,
    outsider,
    send,
    card,
    member,
    album,
    create,
    device,
    invite,
  }
}
test('photos require the picture’s author and a current caregiver on that exact pet', async () => {
  const { net, owner, caregiver, friend, outsider, send, card, member, album, create } =
    await setup()
  const post = (await send(caregiver, photo)).id
  const community = await create('community', 'Hiking group')
  const other = await create('pet', 'Pip')
  const text = (await send(caregiver, { type: 'post', text: 'No image', place: '', topic: '' })).id
  const request = { type: 'add', card, post, member, after: null }
  assert.equal(membership(await album(), caregiver.id), member)
  assert.equal(membership(await album(), owner.id), card)
  assert.equal(membership(await album(), friend.id), undefined)
  assert.throws(() => petPhotos.event({ ...request, extra: true }))
  await assert.rejects(addPhoto(net, friend.id, card, member, post))
  await assert.rejects(addPhoto(net, owner.id, card, card, post))
  await assert.rejects(addPhoto(net, owner.id, community, community, post))
  for (const [who, fields] of [
    [owner, { member: card }],
    [friend, {}],
    [caregiver, { card: other }],
    [caregiver, { post: text }],
    [caregiver, { card: community }],
    [caregiver, { member: card }],
    [caregiver, { after: card }],
  ])
    await send(who, petPhotos.event({ ...request, ...fields }))
  assert.equal((await album()).photos.size, 0)
  assert.equal((await profileBook(net, friend.id)).cards.get(other).photos.size, 0)
  const attached = await send(caregiver, addPhoto(net, caregiver.id, card, member, post))
  assert.equal(attached.body.data.includes('data:image/'), false)
  assert.equal((await album(friend)).photos.get(post).id, attached.id)
  assert.equal(await album(outsider), undefined)
  await assert.rejects(removePhoto(net, friend.id, card, post, attached.id))
  await send(friend, petPhotos.event({ type: 'remove', card, post }))
  assert.equal((await album()).photos.size, 1)
  await send(caregiver, { type: 'remove', parent: post })
  assert.equal((await album()).photos.size, 0)
})

test('leaving and rejoining cannot revive old photos, and removing a card never removes the source post', async () => {
  const { net, owner, caregiver, send, card, member, album, invite } = await setup()
  const post = (await send(caregiver, photo)).id
  const attach = await addPhoto(net, caregiver.id, card, member, post)
  await send(caregiver, attach)
  await send(caregiver, endBond(net, caregiver, member))
  assert.equal((await album()).photos.size, 0)
  const newMember = await invite()
  assert.notEqual(newMember, member)
  assert.equal((await album()).photos.size, 0)
  await assert.rejects(addPhoto(net, caregiver.id, card, member, post))
  await send(caregiver, addPhoto(net, caregiver.id, card, newMember, post))
  assert.equal((await album()).photos.size, 1)
  await send(owner, archiveCard(net, owner, card))
  assert.equal(await album(), undefined)
  assert.equal(net.removed.has(post), false)
})

test('offline duplicates stay removed in either merge order until the uploader explicitly re-adds', async () => {
  const { net, owner, caregiver, send, card, member, album, device } = await setup()
  const linked = await device(caregiver)
  const post = (await send(caregiver, photo)).id
  const local = net.copy()
  const attach = await addPhoto(net, caregiver.id, card, member, post)
  const first = await send(caregiver, attach)
  await send(linked, attach, local)
  const removed = await send(owner, removePhoto(net, owner.id, card, post, first.id))
  for (const [left, right] of [
    [local, net],
    [net, local],
  ]) {
    const { next } = await merge(left, right)
    assert.equal((await album(owner, next)).photos.size, 0)
    await assert.rejects(addPhoto(next, caregiver.id, card, member, post))
    const added = await send(
      linked,
      addPhoto(next, caregiver.id, card, member, post, [removed.id]),
      next,
    )
    assert.equal((await album(owner, next)).photos.get(post).id, added.id)
    await assert.rejects(removePhoto(next, owner.id, card, post, first.id))
    await send(caregiver, removePhoto(next, caregiver.id, card, post, added.id), next)
    assert.equal((await album(owner, next)).photos.size, 0)
  }
})
test('a revoked device’s withdrawn photo association cannot appear on the shared card', async () => {
  const { net, caregiver, send, card, member, album, device } = await setup()
  const linked = await device(caregiver)
  const post = (await send(caregiver, photo)).id
  const revoke = revokeDevice(net, linked.grant)
  await send(linked, addPhoto(net, caregiver.id, card, member, post))
  assert.equal((await album()).photos.size, 1)
  await send(caregiver, revoke)
  assert.equal((await album()).photos.size, 0)
  assert.equal(net.removed.has(post), false)
})
