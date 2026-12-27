// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { identity } from '../docs/protocol/events.js'
import { acceptsCall } from '../docs/app/known.js'
import { prepareMail } from '../docs/protocol/mail.js'
import { grantDevice } from '../docs/protocol/devices.js'
import { publishAuthor } from '../docs/protocol/author.js'
import { previewShare } from '../docs/protocol/sharing.js'
import { proposeAgreement, acceptAgreement } from '../docs/protocol/agreements.js'
import { audienceSlots } from '../docs/protocol/audience.js'
import { bonds, bondBook, offerBond, acceptBond } from '../docs/protocol/bonds.js'
import { Session } from '../docs/app/session.js'
import { personal, importPrivate, exportPrivate } from '../docs/app/device-state.js'
import { addPhoto, profileBook } from '../docs/app/pet-photos.js'
import { view } from '../docs/app/views.js'
import { validWriting } from '../docs/app/drafts.js'
import {
  about,
  previewReaders,
  reviewAudience,
  publicProfileItems,
  saveProfile,
  publishContent,
  ownItems,
  changeItems,
  defaults,
  setDefault,
  shown,
  removeRestricted,
  includeRestricted,
  attachRestricted,
  pausedUntil,
  removeDetail,
} from '../docs/app/visibility.js'

const note = (text) => ({
  kind: 'post',
  body: { type: 'post', text, topic: 'Garden', place: 'Greenhouse' },
})
const pet = (name) => ({
  kind: 'card',
  card: { type: 'card', kind: 'pet', name, about: 'Climbs cupboards.', role: 'Caregiver' },
})
const label = { kind: 'detail', label: 'Hometown', text: 'Rosario' }
function reader(me) {
  const s = new Session(me)
  s.demo = {}
  return s
}
const snapshot = (s, rule) => previewShare(s.net, s.user, rule)
const publish = (s, value, rule = 'public') =>
  publishContent(s, value, rule === 'public' ? rule : snapshot(s, rule))
const profile = async (s) => includeRestricted(s, await profileBook(s.net, s.user))
const history = (s) => JSON.stringify([...s.net.events.values()])
async function setup() {
  const [a, b, c, x] = await Promise.all([identity(), identity(), identity(), identity()])
  const s = reader(a)
  for (const [i, p] of [a, b, c, x].entries())
    await s.send({ type: 'profile', name: 'Person ' + i, bio: '', box: p.box }, p)
  for (const [one, other] of [
    [a, b],
    [b, c],
  ]) {
    await s.meet(other.id, one)
    await s.meet(one.id, other)
  }
  const as = async (p) => {
    const r = reader(p)
    await r.persist(s.net.copy())
    return r
  }
  return { s, a, b, c, x, as }
}

test('restricted text, places, photos, profile fields and pet names stay out of wire history and writer pages', async () => {
  const { s, a, b, c, x, as } = await setup()
  const post = note('Private conversation')
  const image = 'data:image/jpeg;base64,' + 'AAAA'.repeat(3500)
  Object.assign(post.body, { image, alt: 'Rare grebe' })
  const entry = await publish(s, post, 'direct')
  await saveProfile(s, about(s, a.id), 'Author', 'Birdwatcher', snapshot(s, 'two'))
  await publish(s, label, [c.id])
  const kitten = await publish(s, pet('Chutney'), 'self')
  for (const secret of [
    'Garden',
    'Greenhouse',
    'Private conversation',
    'Rare grebe',
    image,
    'Birdwatcher',
    'Rosario',
    'Chutney',
    'cupboards',
  ])
    assert.equal(history(s).includes(secret), false)
  const visible = (session) =>
    view(session)
      .feed('Network')
      .map((e) => e.body.text)
  const one = await as(b)
  const two = await as(c)
  const other = await as(x)
  assert.deepEqual(visible(one), [post.body.text])
  assert.equal(view(one).feed('Search', 'greenhouse').length, 1)
  assert.equal(view(one).posts[0].body.image, image)
  assert.equal(view(two).guides.size, 0)
  for (const r of [two, other]) {
    r.following.add(a.id)
    assert.equal(view(r).feed('Following').length, 0)
    assert.deepEqual(view(r).profilePosts(a.id), [])
  }
  assert.equal(about(one, a.id).text, 'Birdwatcher')
  assert.equal(about(two, a.id).text, 'Birdwatcher')
  assert.equal(about(other, a.id).text, '')
  assert.equal(one.shared.details.size, 0)
  assert.equal(two.shared.details.size, 1)
  assert.equal((await profile(s)).cards.get(kitten.id).name, 'Chutney')
  assert.equal((await profile(one)).cards.size, 0)
  assert.equal((await bondBook(s.net, a.id)).cards.size, 0)
  assert.equal((await publishAuthor(s.net, s.me, [])).profile.bio, '')
  await assert.rejects(publishAuthor(s.net, s.me, [entry.id]))
  assert.equal(s.net.events.get(entry.id).body.type, 'app')
})

test('an outside profile includes only its author’s public fields and card descriptions', async () => {
  const { s, a, b, x, as } = await setup()
  const publicCard = await publish(s, pet('Storm'))
  const published = await publish(s, label)
  await publish(s, pet('Sun'), 'direct')
  await publish(s, { ...label, text: 'Vancouver' }, 'network')
  await s.send(bonds.event(pet('Snow').card), b)
  const invite = await s.send(() =>
    offerBond(
      s.net,
      a,
      b.id,
      { kind: 'member', card: publicCard.id, role: 'Catsitter' },
      audienceSlots(s.net, [a.id, b.id]),
    ),
  )
  await s.send(() => acceptBond(s.net, b, invite.id), b)
  const outsider = await as(x)
  const entries = publicProfileItems(outsider, a.id)
  assert.deepEqual(new Set(entries.map((i) => i.id)), new Set([publicCard.id, published.id]))
  assert.doesNotMatch(JSON.stringify(entries), /Vancouver|Catsitter|Snow|Sun/)
  await changeItems(s, await ownItems(s), null, 3600000)
  assert.equal(publicProfileItems(await as(x), a.id).length, 0)
  await changeItems(s, await ownItems(s), null, 0)
  await removeDetail(s, published.id)
  assert.deepEqual(
    publicProfileItems(await as(x), a.id).map((i) => i.id),
    [publicCard.id],
  )
})
test('a restricted thread has the original people and becomes unavailable with its parent', async () => {
  const { s, b, c, as } = await setup()
  const root = await publish(s, note('Orchids'), 'direct')
  const one = await as(b)
  const reply = { kind: 'reply', root: root.id, parent: root.id, text: 'Water on Wednesdays' }
  const answer = await publish(one, reply, [s.user])
  await s.persist(one.net.copy())
  assert.ok(validWriting(s.net, 'reply.' + answer.id, { text: 'Thanks' }))
  await publish(s, { ...reply, parent: answer.id, text: 'Wednesday it is' }, 'direct')
  const tree = view(s)
  assert.equal(tree.count(tree.posts[0]), 2)
  assert.equal(tree.feed('Search', 'Water on').length, 1)
  assert.equal(view(await as(c)).feed('Search', 'Water on').length, 0)
  assert.ok(!history(s).includes('Wednesday'))
  await changeItems(s, await ownItems(s), snapshot(s, 'network'))
  assert.equal(view(s).count(view(s).posts[0]), 0)
  assert.equal(view(s).feed('Search', 'Water on').length, 0)
  assert.equal(view(await as(c)).feed('Network').length, 1)
})

test('bulk changes withdraw earlier public entries, reseal for different readers and require explicit publication', async () => {
  const { s, b, c, as } = await setup()
  const post = await publish(s, note('Old public post'))
  const card = await publish(s, pet('Opal'))
  await publish(s, label)
  await saveProfile(s, about(s, s.user), 'Kit', 'Old public bio', 'public')
  const original = await ownItems(s)
  assert.equal(original.length, 4)
  await changeItems(s, original, snapshot(s, [b.id]))
  assert.equal(s.net.removed.has(post.id), true)
  assert.equal((await profile(s)).cards.has(card.id), false)
  assert.ok(history(s).includes('Old public post'))
  assert.ok(history(s).includes('Old public bio'))
  assert.equal(s.person(s.user).bio, '')
  assert.equal(about(s, s.user).text, 'Old public bio')
  assert.equal((await profile(await as(c))).cards.size, 0)
  assert.equal((await profile(await as(b))).cards.size, 1)
  assert.equal((await as(c)).shared.details.size, 0)
  await assert.rejects(changeItems(s, original, 'public'), /changed/)
  await changeItems(s, await ownItems(s), snapshot(s, [c.id]))
  const one = await as(b)
  const two = await as(c)
  assert.equal(one.shared.records.size, 0)
  assert.equal(two.shared.records.size, 4)
  assert.equal(about(two, s.user).text, 'Old public bio')
  await changeItems(s, await ownItems(s), 'public')
  assert.equal(s.shared.records.size, 0)
  assert.equal((await ownItems(s)).length, 4)
  assert.deepEqual(
    view(await as(c)).posts.map((e) => e.body.text),
    ['Old public post'],
  )
  assert.equal(s.person(s.user).bio, 'Old public bio')
  await removeDetail(s, [...s.shared.details.keys()][0])
  assert.equal(s.shared.details.size, 0)
})

test('a pause hides existing items from the app until expiry or a signed resume while leaving the author in control', async () => {
  const { s, b, as } = await setup()
  const post = await publish(s, note('Short break'))
  await publish(s, pet('Olive'), 'direct')
  await publish(s, label)
  await saveProfile(s, about(s, s.user), 'Kit', 'Be back soon', 'public')
  const selected = await ownItems(s)
  await changeItems(s, selected, null, 3600000)
  const one = await as(b)
  const expires = pausedUntil(one, post.id)
  assert.ok(expires > Date.now())
  assert.equal(pausedUntil(one, post.id, expires), 0)
  assert.equal(view(s).posts.length, 1)
  assert.equal(view(one).posts.length, 0)
  assert.equal((await profile(one)).cards.size, 0)
  assert.equal(about(one, s.user).text, '')
  for (const item of selected) assert.equal(shown(one, s.user, item.id), false)
  await changeItems(s, selected, null, 0)
  assert.equal(view(await as(b)).posts.length, 1)
  assert.equal((await profile(await as(b))).cards.size, 1)
  assert.equal(about(await as(b), s.user).text, 'Be back soon')
})

test('newly linked devices receive selected earlier keys and timed defaults only in a private transfer', async () => {
  const { s, b } = await setup()
  await setDefault(s, [b.id])
  await setDefault(s, 'self', 86400000)
  const current = defaults(s)
  assert.equal(current.rule, 'self')
  assert.deepEqual(defaults(s, current.until).rule, [b.id])
  const entry = await publish(s, note('Draft Itinerary'), 'self')
  const k = await identity()
  const grant = await s.send(grantDevice(k.id, k.box))
  const phone = reader({ ...k, id: s.user, device: k.id, grant: grant.id })
  await phone.persist(s.net.copy())
  assert.equal(view(phone).posts.length, 0)
  const update = async (include) => {
    const data = await exportPrivate(s.net, s.me, s.prefs, grant.id, include)
    const received = await importPrivate(phone.net, phone.me, phone.prefs, data)
    await phone.persist(phone.net, received.prefs)
  }
  await update(false)
  assert.deepEqual(defaults(phone), current)
  assert.equal(phone.shared.missing.size, 1)
  await update(true)
  assert.equal(phone.shared.missing.size, 0)
  assert.equal(view(phone).posts[0].body.text, 'Draft Itinerary')
  assert.ok(phone.prefs.historyKeys.get(entry.id))
  assert.ok(!history(s).includes('Draft Itinerary'))
  await removeRestricted(phone, entry.id)
  assert.equal(view(phone).posts.length, 0)
  const bogus = JSON.stringify({
    format: '302.private/1',
    entries: [['options', 'audience', { usual: 'everyone' }, 1, s.user]],
    keys: [],
  })
  await assert.rejects(importPrivate(s.net, s.me, personal(), bogus))
})

test('encrypted album associations do not republish photos, survive a card revision and restrict the intersection', async () => {
  const { s, b, c, as } = await setup()
  const cardEvent = await publish(s, pet('Poppy'), 'network')
  const photo = note('Baby picture')
  photo.body.image = 'data:image/jpeg;base64,AAAA'
  const post = await publish(s, photo, 'direct')
  const card = (await profile(s)).cards.get(cardEvent.id)
  const attach = await attachRestricted(
    s,
    card,
    s.shared.posts.get(post.id),
    card.id,
    new AbortController().signal,
  )
  assert.equal((await profile(await as(b))).cards.get(card.id).photos.size, 1)
  assert.equal((await profile(await as(c))).cards.get(card.id).photos.size, 0)
  assert.equal((await ownItems(s)).length, 2)
  await changeItems(
    s,
    (await ownItems(s)).filter((item) => item.id === card.id),
    snapshot(s, 'direct'),
  )
  assert.equal([...(await profile(await as(b))).cards.values()][0].photos.size, 1)
  assert.equal((await profile(await as(c))).cards.size, 0)
  await removeRestricted(s, attach.id)
  assert.equal([...(await profile(s)).cards.values()][0].photos.size, 0)
  assert.equal(view(s).posts.length, 1)
  assert.ok(!history(s).includes('Baby picture'))
  assert.ok(!history(s).includes('Poppy'))
})

test('narrowing a public pet, its photo or both keeps the album together without re-publishing a private link', async () => {
  for (const first of ['both', 'pet', 'photo']) {
    const { s, b, c, as } = await setup()
    const petEntry = await publish(s, pet('Kumquat'))
    const picture = note('On the windowsill')
    picture.body.image = 'data:image/jpeg;base64,AAAA'
    const post = await publish(s, picture)
    await s.send(() => addPhoto(s.net, s.user, petEntry.id, petEntry.id, post.id, undefined))
    const photos = async (reader) =>
      [...(await profile(reader)).cards.values()].flatMap((card) => [...card.photos.values()])
    const selected = (await ownItems(s)).filter(
      (i) => first === 'both' || i.id === (first === 'pet' ? petEntry.id : post.id),
    )
    await changeItems(s, selected, snapshot(s, 'direct'))
    assert.equal((await photos(s)).length, 1)
    assert.equal((await photos(await as(b)))[0].post.body.text, picture.body.text)
    assert.equal((await photos(await as(c))).length, 0)
    if (first !== 'both') {
      const remaining = (await ownItems(s)).filter((i) => !i.access)
      await changeItems(s, remaining, snapshot(s, 'network'))
      assert.equal((await photos(s)).length, 1)
      assert.equal((await photos(await as(b))).length, 1)
      assert.equal((await photos(await as(c))).length, 0)
    }
    await changeItems(s, await ownItems(s), 'public')
    assert.equal((await photos(s)).length, 0)
    assert.equal((await photos(await as(c))).length, 0)
  }
})

test('a stale preview cannot silently include new recipients, share to a blocked person or sign a partial local update', async () => {
  const { s, b, x } = await setup()
  const before = snapshot(s, 'network')
  await s.meet(x.id)
  await s.meet(s.user, x)
  const tip = s.net.tip
  await assert.rejects(publishContent(s, note('Surprise'), before), /changed/)
  assert.equal(s.net.tip, tip)
  const direct = snapshot(s, 'direct')
  await s.send({ type: 'cut', to: b.id, block: true })
  await assert.rejects(publishContent(s, note('Surprise'), direct), /changed/)
  const card = await s.send(bonds.event(pet('Fig').card))
  const current = await ownItems(s)
  await s.send({
    type: 'app',
    namespace: bonds.namespace,
    data: JSON.stringify({ type: 'archive', card: card.id }),
  })
  await assert.rejects(changeItems(s, current, snapshot(s, 'self')), /changed/)
  assert.equal(view(s).posts.length, 0)
})

test('a temporary audience can only narrow what was readable, including for an outside follower with updates', async () => {
  const { s, a, b, c, x, as } = await setup()
  const pub = await publish(s, note('Seen on Saturday'))
  const limited = await publish(s, note('Tuesday'), 'direct')
  const mine = await publish(s, note('Private journal'), 'self')
  const selected = await ownItems(s)
  await changeItems(s, selected, snapshot(s, [c.id]), 3600000)
  const outsider = await as(x)
  outsider.prefs.following.add(a.id)
  assert.equal(view(outsider).feed('Following').length, 0)
  assert.deepEqual(view(await as(b)).posts, [])
  assert.deepEqual(
    view(await as(c)).posts.map((e) => e.id),
    [pub.id],
  )
  assert.equal(view(s).posts.length, 3)
  assert.equal(s.shared.paused.get(pub.id).readers[0], c.id)
  await changeItems(s, selected, null, 0)
  assert.equal(view(await as(b)).posts.length, 2)
  const resumed = await as(x)
  resumed.prefs.following.add(a.id)
  assert.equal(view(resumed).feed('Following').length, 1)
  assert.equal(view(await as(c)).posts.length, 1)
  await changeItems(s, selected, snapshot(s, 'direct'))
  assert.equal(s.shared.posts.has(limited.id), true)
  assert.equal(s.shared.posts.has(mine.id), false)
  await assert.rejects(changeItems(s, await ownItems(s), snapshot(s, 'direct')), /already/)
})

test('either signer can temporarily hide a role and neither can release the other’s hold', async () => {
  for (const kind of ['relationship', 'member'])
    for (const limited of [true, false]) {
      const { s, a, b, c, as } = await setup()
      const card = kind === 'member' && (await publish(s, pet('Macaroon')))
      const terms = card
        ? { kind, card: card.id, role: 'Guardian' }
        : { kind, fromRole: 'Sibling', toRole: 'Sibling' }
      const offer = limited
        ? await s.publishSeries(async () => ({
            series: await proposeAgreement(s.net, a, b.id, terms, snapshot(s, 'network')),
          }))
        : await s.send(() => offerBond(s.net, a, b.id, terms, audienceSlots(s.net, [a.id, b.id])))
      const partner = await as(b)
      if (limited)
        await partner.publishSeries(async () => ({
          series: await acceptAgreement(partner.net, b, offer.id),
        }))
      else await partner.send(() => acceptBond(partner.net, b, offer.id))
      await s.persist(partner.net.copy())
      const visible = async (viewer) => {
        const book = await profile(await as(viewer))
        return card ? book.cards.get(card.id).people.has(b.id) : book.relationships.has(offer.id)
      }
      assert.ok(await visible(c))
      const selected = (await ownItems(partner)).filter((e) => e.joint)
      assert.equal(selected.length, 1)
      await changeItems(partner, selected, null, 3600000)
      await s.persist(partner.net.copy())
      assert.equal(await visible(c), false)
      assert.equal(await visible(a), true)
      assert.equal(await visible(b), true)
      await changeItems(s, selected, null, 86400000)
      await partner.persist(s.net.copy())
      await changeItems(partner, selected, null, 0)
      await s.persist(partner.net.copy())
      assert.equal(await visible(c), false)
      await changeItems(s, selected, null, 0)
      assert.equal(await visible(c), true)
      await assert.rejects(changeItems(s, selected, snapshot(s, 'self')), /shared/)
    }
})

test('People I know updates on mutual agreement, freezes old readers and checks stale previews', async () => {
  const { s, a, b, c, as } = await setup()
  const pair = [a.id, c.id]
  const readers = () => previewReaders(s, 'known')
  await setDefault(s, 'known')
  assert.equal(defaults(s).rule, 'known')
  const before = readers()
  assert.deepEqual(before.members, [a.id, b.id].sort())
  await publishContent(s, note('Before'), before)
  const ask = await s.mail(pair, { mode: 'friend', action: 'ask', epoch: [] })
  assert.deepEqual(readers().members, before.members)
  s.prefs.transport.set('calls', 'known')
  assert.equal(acceptsCall(s, c.id), false)
  await s.send(
    await prepareMail(s.net, c, pair, { mode: 'friend', action: 'accept', target: ask.id }),
    c,
  )
  assert.equal(acceptsCall(s, c.id), true)
  s.prefs.transport.set('calls', 'direct')
  assert.equal(acceptsCall(s, c.id), false)
  assert.equal(acceptsCall(s, b.id), true)
  assert.throws(() => reviewAudience(s, before))
  const together = readers()
  assert.deepEqual(together.members, [a.id, b.id, c.id].sort())
  await publishContent(s, note('Together'), together)
  await s.mail(pair, { mode: 'friend', action: 'end', targets: [ask.id] })
  assert.throws(() => reviewAudience(s, together))
  assert.deepEqual(readers().members, before.members)
  await publishContent(s, note('After'), readers())
  assert.deepEqual(
    view(await as(c))
      .feed('Network')
      .map((e) => e.body.text),
    ['Together'],
  )
  assert.equal(view(await as(b)).feed('Network').length, 3)
})
