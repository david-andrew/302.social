// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fixture } from './browser.mjs'
import { tab, phrase } from './flows.mjs'
import { saveBackup } from './backup.mjs'
import { openSnapshot } from '../docs/app/local.js'
import { readBackup, unlock } from '../docs/app/vault.js'

async function exercise(password) {
  const { Session } = await import('/app/session.js')
  const { stored, replace, readPages } = await import('/app/store.js')
  const { snapshot, snapshotBytes } = await import('/app/local.js')
  const { openDeviceSnapshot, checkDeviceSpace } = await import('/app/device-pages.js')
  const { usage } = await import('/app/storage.js')
  const require = (ok, what) => {
    if (!ok) throw Error(what)
  }
  const rejected = async (fn, label) => {
    try {
      await fn()
    } catch {
      return
    }
    throw Error(label)
  }
  const start = await Session.create('Working offline', password)
  const post = (text) => ({ type: 'post', place: '', topic: 'A place to return', text })
  const more = async (s, number) => {
    const next = s.net.copy()
    for (let i = 0; i < number; i++) {
      const body = post('Practice entry ' + i + ' ' + '林と海🌲'.repeat(646))
      await next.ingest(await next.make(s.me, body), true)
    }
    return next
  }
  const exact = (s) => {
    const bytes = snapshotBytes(s.net, s.state()).length
    require(usage(s).bytes === bytes, 'capacity differs from backup length')
    require(checkDeviceSpace(s.net, s.state(), s.vault.history) === bytes, 'preflight size')
  }

  // Simulate upgrading an actual monolithic version-one copy with a long history.
  const net = await more(start, 55)
  const history = await snapshot(start.me, net, start.state())
  await replace(start.vault, { ...start.vault, history })
  start.close()
  const session = await Session.resume(await stored(), password)
  require(session.net.tip === net.tip, 'legacy unlock')
  const stale = await Session.resume(await stored(), password)
  await session.changePreferences((p) => p.saved.add([...net.events.keys()][1]))
  exact(session)
  const root = await stored()
  const pages = await readPages(192)
  require(root.history.format === 2 && pages.length >= 2, 'several encrypted pages')
  require(!JSON.stringify([root, pages]).includes('Practice entry'), 'keep data encrypted')
  await rejected(() => stale.persist(stale.net), 'a stale writer must not replace a newer copy')
  await stale.readDevice()
  await stale.send(post('After a tab change'))
  await session.readDevice()
  require(session.net.tip === stale.net.tip, 'catch up across tabs')
  stale.close()
  exact(session)
  require(JSON.stringify(pages) ===
    JSON.stringify(await readPages(192)), 'previous pages stay intact')
  const current = await stored()
  const suffix = await more(session, 26)
  const before = session.net.tip
  // Model an interruption between appending ciphertext and committing the
  // header. Both writes must roll back, then a normal retry can succeed.
  const proto = IDBObjectStore.prototype,
    add = proto.add,
    put = proto.put
  let appended = 0
  proto.add = function (...args) {
    appended++
    return add.apply(this, args)
  }
  proto.put = function (...args) {
    const req = put.apply(this, args)
    this.transaction.abort()
    return req
  }
  try {
    await rejected(() => session.persist(suffix), 'abort')
  } finally {
    proto.put = put
    proto.add = add
  }
  require(appended > 0, 'interrupted after writing a page')
  require(session.net.tip === before &&
    (await stored()).history.iv === current.history.iv, 'keep old head')
  require(JSON.stringify(pages) ===
    JSON.stringify(await readPages(192)), 'roll back all page writes')
  require((await openDeviceSnapshot(session.me, (await stored()).history)).net.tip ===
    before, 'open last good copy')

  await session.persist(suffix)
  exact(session)
  const expanded = await readPages(192)
  require(expanded.length > pages.length && pages.every((p, i) => p === expanded[i]), 'append only')
  await session.send(post('A new day'))
  exact(session)
  const latest = await stored()
  const result = await openDeviceSnapshot(session.me, latest.history)
  require(result.net.tip === session.net.tip, 'all events survive')
  const final = result.net.tip
  session.close()
  return { tip: final, n: result.net.events.size, pages: expanded.length }
}
test(
  'large encrypted histories upgrade atomically, append, back up, restore and erase',
  { timeout: 45000 },
  async (t) => {
    const site = await fixture(t)
    const a = await tab(site)
    const expected = await a.js('(' + exercise.toString() + ')(' + JSON.stringify(phrase) + ')')
    await a.go()
    await a.has('Welcome back')
    await a.fill('password', phrase)
    await a.button('Unlock')
    await a.ready()
    await a.has('A new day')
    const file = await saveBackup(site, a)
    const data = await readFile(file)
    const backup = readBackup(data)
    assert.equal(backup.history.format, undefined)
    const owner = await unlock(backup, phrase)
    const { net, state } = await openSnapshot(owner, backup.history)
    assert.equal(net.tip, expected.tip)
    assert.equal(net.events.size, expected.n)
    assert.equal(state.saved.length, 1)
    const restored = await tab(site)
    const replay = await restored.js(
      '(async()=>{const {Session}=await import("/app/session.js");const s=await Session.resume(' +
        JSON.stringify(backup) +
        ',' +
        JSON.stringify(phrase) +
        ',true);return [s.net.tip,s.vault.history.format,!!s.restoring]})()',
    )
    assert.deepEqual(replay, [expected.tip, 2, true])
    await a.button('Account and settings')
    await a.button('Forget this profile')
    await a.wait('!!document.querySelector("dialog[open] input[type=checkbox]")')
    await a.click('dialog[open] input[type=checkbox]')
    await a.button('Remove from this browser')
    await a.wait('!!document.querySelector("#begin")')
    const remaining = await a.js(
      '(async()=>{const {stored,readPages}=await import("/app/store.js");return [(await readPages(192)).length,!!await stored()]})()',
    )
    assert.deepEqual(remaining, [0, false])
    await a.clean()
  },
)

async function testPhoto() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 600
  const c = canvas.getContext('2d')
  const pixels = c.createImageData(600, 600)
  for (let i = 0; i < pixels.data.length; i += 60000)
    crypto.getRandomValues(pixels.data.subarray(i, i + 60000))
  c.putImageData(pixels, 0, 0)
  return canvas.toDataURL('image/jpeg', 0.82)
}
test('a public photo uses an encrypted page and stays in the portable backup', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  const exercise = async (password, photo) => {
    const { Session } = await import('/app/session.js')
    const { publishContent } = await import('/app/visibility.js')
    const { stored } = await import('/app/store.js')
    const { snapshotBytes } = await import('/app/local.js')
    const { deviceSnapshot } = await import('/app/device-pages.js')
    const { usage } = await import('/app/storage.js')
    const s = await Session.create('Lake', password)
    const image = await photo()
    const e = await publishContent(
      s,
      { kind: 'post', body: { type: 'post', image, text: 'Water', topic: '', place: '' } },
      'public',
    )
    const before = s.vault.history
    const cost = usage(s).bytes
    const same = await deviceSnapshot(s.me, s.net, s.state(), before)
    const exact = snapshotBytes(s.net, s.state()).length
    const inLog = JSON.stringify([...s.net.events.values()]).includes(image)
    await s.toggle('saved', e.id)
    s.close()
    const b = await Session.resume(await stored(), password)
    const survives = b.prefs.photoFiles.get(e.id) === image
    b.close()
    return {
      cost,
      exact,
      size: image.length,
      preview: e.body.image.length,
      index: before.data.length,
      format: before.format,
      writes: same.writes.length,
      inLog,
      survives,
      id: e.id,
    }
  }
  const result = await a.js(
    '(' + exercise.toString() + ')(' + JSON.stringify(phrase) + ',' + testPhoto.toString() + ')',
  )
  assert.equal(result.cost, result.exact)
  assert.equal(result.format, 3)
  assert.ok(result.size > 65000 && result.preview <= 32000 && result.index < 50000)
  assert.ok(!result.inLog && result.survives)
  assert.equal(result.writes, 0)
  t.diagnostic(
    JSON.stringify({
      fullLength: result.size,
      previewLength: result.preview,
      encryptedIndex: result.index,
    }),
  )
  await a.go()
  await a.has('Welcome back')
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.ready()
  const file = readBackup(await readFile(await saveBackup(site, a)))
  const owner = await unlock(file, phrase)
  const { state } = await openSnapshot(owner, file.history)
  assert.equal(new Map(state.photoFiles).get(result.id).length, result.size)
  const restored = await tab(site)
  const size = await restored.js(
    '(async()=>{const {Session}=await import("/app/session.js");const s=await Session.resume(' +
      JSON.stringify(file) +
      ',' +
      JSON.stringify(phrase) +
      ',true);return [...s.prefs.photoFiles.values()][0].length})()',
  )
  assert.equal(size, result.size)
  await a.clean()
})

test('a missing optional photo cannot lock out the owner or prevent another post', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  const run = async (password, photo) => {
    const { Session } = await import('/app/session.js')
    const { stored } = await import('/app/store.js')
    const { publishContent } = await import('/app/visibility.js')
    const s = await Session.create('Tree', password)
    const image = await photo()
    const body = { type: 'post', text: 'One', topic: '', place: '' }
    const posted = await publishContent(s, { kind: 'post', body: { ...body, image } }, 'public')
    s.close()
    // This test owns the entire isolated browser store.
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('keyval-store', 1)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('keyval', 'readwrite')
        tx.objectStore('keyval').delete(
          IDBKeyRange.bound(['302-v1', 'photo', ''], ['302-v1', 'photo', '~']),
        )
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onabort = reject
      }
    })
    const back = await Session.resume(await stored(), password)
    const before = back.missingPhotos
    const next = await back.send({ ...body, text: 'Two' })
    back.close()
    const again = await Session.resume(await stored(), password)
    return [
      before,
      again.net.events.get(posted.id).body.image === posted.body.image,
      again.net.events.has(next.id),
      again.prefs.photoFiles.size,
    ]
  }
  assert.deepEqual(
    await a.js(
      '(' + run.toString() + ')(' + JSON.stringify(phrase) + ',' + testPhoto.toString() + ')',
    ),
    [1, true, true, 0],
  )
  await a.clean()
})
