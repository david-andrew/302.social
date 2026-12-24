// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fixture } from './browser.mjs'
import { tab, phrase, connect } from './flows.mjs'
import { authenticator, unlockHere, onRelay, peopleSite } from './people-site.mjs'
import { saveBackup } from './backup.mjs'

const inspect = (p, expression) =>
  p.js(
    'import("/app/store.js").then(async store=>{const v=await store.stored(),login=await store.savedLogin();return ' +
      expression +
      '})',
  )
const locked = (p) => p.has('Welcome back', '.gate')
async function timing(p, mode, minutes) {
  await p.button('Account and settings')
  await p.button('Automatic lock')
  await p.fill('sessionMode', mode)
  if (minutes !== undefined) await p.fill('idleMinutes', String(minutes))
}
async function save(p, pass = phrase) {
  await p.fill('currentPassword', pass)
  await p.button('Save lock time')
  await p.has('Lock time saved', 'dialog')
  await p.closeModal()
}

test('switching apps hides the screen immediately and finishes pending private drafts without sending', async (t) => {
  const site = await fixture(t)
  const friend = await tab(site)
  const p = await tab(site)
  await friend.enroll('Morgan')
  await p.enroll('Jo')
  await connect(p, friend)
  await p.send('Page.bringToFront')
  await timing(p, 'away')
  await save(p)
  const leave = async (text) => {
    // Enter text and leave in the same task, before the editor's timer.
    const hidden = await p.js(`(()=>{
      const field = document.querySelector('dialog [name=text]')
      field.value=${JSON.stringify(text)}
      field.dispatchEvent(new Event('input', {bubbles:true}))
      Object.defineProperty(document, 'hidden', {value:true})
      document.dispatchEvent(new Event('visibilitychange'))
      return !document.querySelector('#app').childElementCount
    })()`)
    assert.ok(hidden)
    await locked(p)
    await unlockHere(p)
    assert.equal(await p.js('document.querySelectorAll("article[data-post]").length'), 0)
  }
  await p.button('New post')
  await leave('Last few words of a post')
  await p.button('Saved')
  await p.button('Drafts')
  await p.has('Last few words of a post', 'dialog')
  await p.closeModal()
  await p.button('Messages')
  await p.button('Message')
  await leave('Keep this in my draft')
  await p.button('Messages')
  await p.click('.openChat')
  await p.wait('document.querySelector("dialog [name=text]")?.value==="Keep this in my draft"')
  assert.equal(await p.js('document.querySelectorAll(".messageLine").length'), 0)
  await p.clean()
  await friend.clean()
})

test('staying signed in is opt-in, survives all tabs closing and ends on manual lock', async (t) => {
  const site = await fixture(t)
  const a = await tab(site, { width: 320, height: 760 })
  await a.enroll('Sam')
  const id = await inspect(a, 'v.id')
  assert.equal(await inspect(a, '!!login'), false)
  await a.go('/index.html')
  await locked(a)
  await unlockHere(a)
  await timing(a, 'stay')
  assert.equal(await a.js('document.querySelector("[name=idleMinutes]").value'), '120')
  await a.has('Anyone using this browser', 'dialog')
  assert.ok(
    await a.js(
      'document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth+1',
    ),
  )
  await a.snap('stay-signed-in')
  await a.fill('currentPassword', 'a different passphrase')
  await a.button('Save lock time')
  await a.has('Check your passphrase', 'dialog')
  assert.equal(await inspect(a, '!!login'), false)
  await save(a)
  const token = await inspect(a, 'v.loginId')
  assert.ok(token)
  assert.deepEqual(
    await inspect(
      a,
      '[v.sessionMode,v.idleMinutes,login.token===v.loginId,login.key.extractable,login.key.algorithm.name]',
    ),
    ['stay', 120, true, false, 'AES-GCM'],
  )
  const file = await readFile(await saveBackup(site, a), 'utf8')
  assert.ok(!file.includes(token) && !file.includes(phrase))
  assert.deepEqual(Object.keys(JSON.parse(file)).sort(), [
    'browser',
    'history',
    'id',
    'password',
    'version',
  ])
  await a.close()
  const b = await tab(site, { context: a.context })
  await b.ready()
  assert.equal(await inspect(b, 'v.id'), id)
  const c = await tab(site, { context: a.context })
  await c.ready()
  await b.button('Account and settings')
  await b.button('Lock this device')
  await locked(b)
  await locked(c)
  assert.equal(await inspect(b, '!!login || !!v.loginId'), false)
  await c.go('/index.html')
  await locked(c)
  await unlockHere(b)
  assert.notEqual(await inspect(b, 'v.loginId'), token)
  assert.equal(
    await inspect(b, 'store.recordActivity(' + JSON.stringify(token) + ',Date.now())'),
    false,
  )
  await b.go('/index.html')
  await b.ready()
  await timing(b, 'tab')
  await save(b)
  assert.equal(await inspect(b, '!!login || !!v.loginId'), false)
  await b.go('/')
  await locked(b)
  await b.clean()
  await c.clean()
})

test('a failed sign-in save leaves the original policy intact and an interrupted lock is retried', async (t) => {
  const site = await fixture(t)
  const p = await tab(site)
  await p.enroll('Casey')
  await timing(p, 'stay')
  await p.js(`{
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function(value, key) {
      if (key === '302-signed-in') {
        IDBObjectStore.prototype.put = original
        throw new DOMException('Cannot clone this key', 'DataCloneError')
      }
      return original.apply(this, arguments)
    }
    true
  }`)
  await p.fill('currentPassword', phrase)
  await p.button('Save lock time')
  await p.has('This browser can’t save a sign-in', 'dialog')
  assert.equal(await inspect(p, '!!login || !!v.loginId || v.sessionMode === "stay"'), false)
  await save(p)
  await p.button('Account and settings')
  // Fail the first attempt to remove the saved sign-in. The next page
  // needs to finish the lock before showing the gate.
  await p.js(`{
    const original = IDBObjectStore.prototype.delete
    IDBObjectStore.prototype.delete = function(key) {
      if (key === '302-signed-in') {
        queueMicrotask(() => this.transaction.abort())
      }
      return original.apply(this, arguments)
    }
    true
  }`)
  await p.button('Lock this device')
  await locked(p)
  assert.equal(await inspect(p, '!!v.loginId || !!login'), false)
  assert.equal(await p.js('localStorage.getItem("302-lock-pending")'), null)
  await p.go('/')
  await locked(p)
  await unlockHere(p)
  assert.ok(await inspect(p, '!!login'))
  await p.clean()
})

test('using one tab extends the other tab’s deadline and a stale timeout cannot end it', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.enroll('Casey')
  await timing(a, 'stay', 1)
  await save(a)
  const start = await inspect(a, 'login.last')
  const b = await tab(site, { context: a.context })
  await b.ready()
  await b.js(`Date.now=()=>${start + 45000};
    window.channel = new BroadcastChannel('302-device')
    channel.onmessage = e => { if (e.data?.loginId) window.sharedAt = e.data.at }
    true`)
  await a.send('Page.bringToFront')
  await a.js('Date.now=()=>' + (start + 45000))
  await a.click('header button[aria-label=Home]')
  await b.wait('window.sharedAt===' + (start + 45000))
  await inspect(b, 'store.endLogin(v.loginId,' + start + ')')
  assert.equal(await inspect(a, 'login.last'), start + 45000)
  await b.js('channel.close();Date.now=()=>' + (start + 75000) + ';true')
  await b.send('Page.bringToFront')
  await b.button('Account and settings')
  await b.has('Lock this device', 'dialog')
  await b.clean()
  await a.clean()
})

test('a suspended tab that missed the activity announcement rechecks before asking for a passphrase', async (t) => {
  const site = await fixture(t)
  const p = await tab(site)
  await p.enroll('Kim')
  await timing(p, 'stay', 1)
  await save(p)
  const start = await inspect(p, 'login.last')
  // Simulate a durable update from a second window without its broadcast.
  await p.js('Date.now=()=>' + (start + 40000))
  assert.ok(await inspect(p, 'store.recordActivity(login.token, Date.now())'))
  const now = 'Date.now=()=>' + (start + 75000)
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: now + '; window.reopened=true' })
  await p.js(now + ';document.dispatchEvent(new Event("visibilitychange"));true')
  await p.wait('window.reopened')
  await p.ready()
  assert.equal(await inspect(p, 'login.last'), start + 40000)
  await p.clean()
})

test('real activity extends the idle deadline, a reload does not, and a sleeping tab expires', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.enroll('Jamie')
  await timing(a, 'stay', 1)
  await save(a)
  const start = await inspect(a, 'login.last')
  await a.send('Page.bringToFront')
  await a.js('Date.now=()=>' + (start + 43000))
  await a.click('header button[aria-label=Home]')
  await a.wait(
    'import("/app/store.js").then(async s=>(await s.savedLogin()).last===' + (start + 43000) + ')',
  )
  const later = await a.send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'Date.now=()=>' + (start + 75000),
  })
  await a.go('/index.html')
  await a.ready()
  assert.equal(await inspect(a, 'login.last'), start + 43000)
  await a.send('Page.removeScriptToEvaluateOnNewDocument', later)
  await a.js(
    'Date.now=()=>' +
      (start + 103001) +
      ';document.dispatchEvent(new Event("visibilitychange"));true',
  )
  await locked(a)
  assert.equal(await inspect(a, '!!login || !!v.loginId'), false)
  await a.go('/')
  await locked(a)
  await a.clean()
})

test('expiry with the app closed and a clock moving backwards both require a fresh unlock', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.enroll('Ziggy')
  await timing(a, 'stay')
  await save(a)
  for (const delta of [2 * 3600000, -10000]) {
    const time = await inspect(a, 'login.last')
    const step = await a.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'Date.now=()=>' + (time + delta),
    })
    await a.go(delta < 0 ? '/' : '/index.html')
    await locked(a)
    assert.equal(await inspect(a, '!!login || !!v.loginId'), false)
    await a.send('Page.removeScriptToEvaluateOnNewDocument', step)
    await unlockHere(a)
  }
  await a.clean()
})

test('the manual-only option ends on passphrase change and forgetting removes the new login', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.enroll('Dylan')
  await timing(a, 'stay', 0)
  await save(a)
  const day = await a.send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'const clock=Date.now; Date.now=()=>clock()+86400000',
  })
  await a.go('/index.html')
  await a.ready()
  await a.send('Page.removeScriptToEvaluateOnNewDocument', day)
  const next = 'A second passphrase for this test'
  await a.button('Account and settings')
  await a.button('Change passphrase')
  await a.fill('currentPassword', phrase)
  await a.fill('newPassword', next)
  await a.fill('repeat', next)
  await a.button('Save passphrase')
  await a.has('Passphrase changed', 'dialog')
  assert.equal(await inspect(a, '!!login || !!v.loginId'), false)
  await a.go('/')
  await locked(a)
  await unlockHere(a, next)
  assert.equal(await inspect(a, '!!login && !!v.loginId'), true)
  await a.button('Account and settings')
  await a.button('Forget this profile')
  await a.click('dialog [name=accept]')
  await a.button('Remove from this browser')
  await a.wait('!!document.querySelector("#begin")')
  assert.equal(await inspect(a, '!!login || !!v'), false)
  await a.clean()
})

test('switching away locks a phone without disabling its screen lock or creating a saved session', async (t) => {
  const site = await fixture(t)
  const p = await tab(site, { width: 360, height: 780 })
  const url = site.url.replace('127.0.0.1', 'localhost')
  await p.go(url)
  await authenticator(p)
  await p.enroll('Jules')
  await p.button('Account and settings')
  await p.button('Remember this device')
  await p.click('dialog .localSetup summary')
  await p.fill('sessionMode', 'away')
  await p.snap('switch-away')
  await p.fill('currentPassword', phrase)
  await p.button('Remember this device')
  await p.has('Device remembered', 'dialog h2')
  await p.closeModal()
  assert.deepEqual(await inspect(p, '[v.sessionMode,!!v.passkey,!!login]'), ['away', true, false])
  await p.js(
    'Object.defineProperty(document,"hidden",{value:true}); document.dispatchEvent(new Event("visibilitychange")); true',
  )
  await locked(p)
  await p.button('Unlock with this device')
  await p.ready()
  await p.go(url + '/index.html')
  await locked(p)
  await p.clean()
})

test(
  'the service must confirm access before a saved login can open messages',
  onRelay,
  async (t) => {
    const { open, url } = await peopleSite(t)
    const p = await open('Jordan')
    await timing(p, 'stay')
    await save(p)
    await p.go(url + '/index.html')
    await p.ready()
    await p.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.fetch=async()=>{throw new TypeError("Test service unavailable")}',
    })
    await p.go(url)
    await locked(p)
    await p.has('Couldn’t check for a lock or removal', '.gate')
    assert.equal(await inspect(p, '!!login || !!v.loginId'), false)
    await unlockHere(p)
    assert.equal(await inspect(p, '!!login || !!v.loginId'), false)
    await p.clean()
  },
)
