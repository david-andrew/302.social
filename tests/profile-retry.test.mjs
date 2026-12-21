// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { phrase, tab } from './flows.mjs'
import { setup, phone, options } from './invited.mjs'

test(
  'a storage retry keeps the invitation in this tab without contacting the group',
  options,
  async (t) => {
    const { site, url, traffic } = await setup(t)
    const p = await tab(site, phone)
    await p.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (...args) {
      if (args[0] === 'keyval-store') {
        IDBFactory.prototype.open = open
        throw new DOMException('Storage is unavailable', 'InvalidStateError')
      }
      return open.apply(this,args)
    }
  })()`,
    })
    // Force a fresh document so the invitation arrives during startup.
    await p.send('Page.navigate', { url: url.replace('/#', '/index.html#') })
    await p.has('Allow site storage', 'main')
    await p.has('invitation is still in this tab', '.storageProblem')
    assert.equal(await p.js('location.hash'), '')
    assert.equal(await p.js('document.querySelector(".entry").hidden'), true)
    await p.snap('storage-unavailable')
    await p.button('Try again')
    await p.has('Group invitation')
    assert.equal(await p.js('location.hash'), '')
    assert.equal(await p.js('!!document.querySelector("main .storageProblem")'), false)
    assert.equal(traffic.length, 0)
    await p.clean()
  },
)

test('a closed database can reopen before the next request without replaying writes', async (t) => {
  const site = await fixture(t)
  const p = await tab(site)
  await p.enroll('Dee')
  await p.js(`(() => {
    const transaction = IDBDatabase.prototype.transaction
    window.commits = 0
    let closeNext = true
    IDBDatabase.prototype.transaction = function (...args) {
      if (this.name === 'keyval-store' && closeNext) {
        closeNext = false
        this.close()
      }
      const tx = transaction.apply(this,args)
      if (this.name === 'keyval-store' && args[1] === 'readwrite')
        tx.addEventListener('complete', () => { window.commits++ })
      return tx
    }
  })()`)
  const read =
    '(async()=>{const {stored}=await import("/app/store.js");return (await stored()).id})()'
  const before = await p.js(read)
  assert.equal(await p.js('window.commits'), 0)
  await p.button('New post')
  await p.fill('text', 'Still here after the connection closed')
  await p.button('Post publicly')
  await p.has('Still here after the connection closed', 'main')
  assert.equal(await p.js(read), before)
  await p.go()
  await p.fill('password', phrase)
  await p.button('Unlock')
  await p.has('Still here after the connection closed', 'main')
  assert.equal(await p.js('document.querySelectorAll("article[data-post]").length'), 1)
  await p.clean()
})

test('a temporary history error lets the person retry without overwriting the saved history', async (t) => {
  const site = await fixture(t)
  const a = await tab(site, phone)
  await a.enroll('Harper')
  await a.button('Write a public post')
  await a.fill('text', 'Check that the history is still here.')
  await a.button('Post publicly')
  await a.has('Check that the history is still here.', 'main')
  await a.go()
  await a.has('Welcome back')
  const history =
    '(async()=>{const {stored}=await import("/app/store.js");return (await stored()).history.iv})()'
  const before = await a.js(history)
  await a.js(`(() => {
    const decrypt = SubtleCrypto.prototype.decrypt
    SubtleCrypto.prototype.decrypt = function (params, ...args) {
      if (params.additionalData) {
        SubtleCrypto.prototype.decrypt = decrypt
        throw new DOMException('Temporary read interruption','OperationError')
      }
      return decrypt.call(this,params,...args)
    }
  })()`)
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.has('Try again', '#unlockProblem')
  assert.equal(await a.js(history), before)
  assert.equal(await a.js('!!document.querySelector("article[data-post]")'), false)
  await a.snap('history-retry')
  await a.button('Unlock')
  await a.has('Check that the history is still here.', 'main')
  assert.equal(await a.js(history), before)
  await a.clean()
})

test('a tab left on the lock screen opens the latest copy of the same profile', async (t) => {
  const site = await fixture(t)
  const a = await tab(site, phone)
  await a.enroll('Jess')
  const later = await tab(site, { ...phone, context: a.context })
  await later.has('Welcome back')
  await a.button('Write a public post')
  await a.fill('text', 'Posted while the other tab was locked.')
  await a.button('Post publicly')
  await a.has('Posted while the other tab was locked.', 'main')
  await a.close()
  await later.fill('password', phrase)
  await later.button('Unlock')
  await later.has('Posted while the other tab was locked.', 'main')
  await later.clean()
})

test('a second key creation failure leaves the form ready to try again without saving', async (t) => {
  const site = await fixture(t)
  const p = await tab(site, { width: 320, height: 640 })
  await p.js(`(() => {
    const generate = SubtleCrypto.prototype.generateKey
    window.keyAttempts = 0
    SubtleCrypto.prototype.generateKey = async function (...args) {
      if (args[0] === 'Ed25519' && ++window.keyAttempts <= 2)
        throw new DOMException('Interrupted','OperationError')
      return generate.apply(this, args)
    }
  })()`)
  await p.button('Create a profile')
  await p.fill('name', 'Nico')
  await p.fill('password', phrase)
  await p.click('[name=consent]')
  await p.button('Create profile')
  await p.has('Nothing was saved. Try again', 'dialog form [role=alert]')
  assert.equal(await p.js('keyAttempts'), 2)
  assert.equal(await p.js('import("/app/store.js").then(async s=>!!await s.stored())'), false)
  assert.ok(
    await p.js(`(() => {
      const form = document.querySelector('dialog form')
      const box = form.querySelector('[role=alert]').getBoundingClientRect()
      return form.elements.name.value === 'Nico' && form.elements.consent.checked &&
        form.checkValidity() && box.top >= 0 && box.bottom <= innerHeight
    })()`),
  )
  await p.button('Create profile')
  await p.button('Later in Settings')
  await p.ready()
  assert.equal(await p.js('keyAttempts'), 3)
  await p.clean()
})

test('setup checks the new keys before saving a profile and lets a failed check be retried', async (t) => {
  const site = await fixture(t)
  const p = await tab(site, phone)
  await p.js(`(() => {
    const decrypt = SubtleCrypto.prototype.decrypt
    SubtleCrypto.prototype.decrypt = function (params, ...args) {
      SubtleCrypto.prototype.decrypt = decrypt
      throw new DOMException('Interrupted key read','OperationError')
    }
  })()`)
  await p.button('Create a profile')
  await p.fill('name', 'Mel')
  await p.fill('password', phrase)
  await p.click('[name=consent]')
  await p.button('Create profile')
  await p.has('couldn’t reopen the new keys', 'dialog')
  assert.equal(await p.js('import("/app/store.js").then(async s=>!!await s.stored())'), false)
  await p.button('Create profile')
  await p.button('Later in Settings')
  await p.ready()
  await p.go()
  await p.fill('password', phrase)
  await p.button('Unlock')
  await p.ready()
  await p.clean()
})
