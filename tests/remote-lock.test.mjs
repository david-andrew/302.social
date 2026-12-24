// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { connectRelay, phrase, tab } from './flows.mjs'
import { deviceMenu, pair, privateSync, secondPhrase } from './pair.mjs'
import { onRelay, peopleSite, authenticator, unlockHere, profileOf } from './people-site.mjs'

async function remember(p, pass = phrase) {
  await authenticator(p)
  await p.button('Account and settings')
  await p.button('Remember this device')
  await p.fill('methodName', 'My screen')
  await p.fill('currentPassword', pass)
  await p.button('Remember this device')
  await p.has('Device remembered')
  await p.button('Done')
  await p.closeModal()
}
async function choose(p) {
  await deviceMenu(p)
  await p.button('Sign-in methods')
  await p.button('Who can lock this device?')
  await p.has('Choose a person')
  await p.js('document.querySelector("[name=helper]").selectedIndex=1')
  await p.button('Review permission')
  await p.has('Let Billie lock this device?')
  if (!(await p.js('!!document.querySelector("[name=confirmMethod]")')))
    await p.fill('currentPassword', phrase)
  await p.button('Allow one lock')
  await p.has('Permission saved')
  await p.js('navigator.clipboard.writeText=async value=>{globalThis.copied=value}')
  await p.click('dialog .localSetup summary')
  await p.button('Copy my instructions')
  const instructions = await p.js('globalThis.copied')
  assert.match(instructions, /Billie/)
  assert.match(instructions, /Original device/)
  assert.ok(!instructions.includes(phrase) && !instructions.includes('My screen'))
  await p.button('Done')
}
async function help(p) {
  await profileOf(p, 'Alex')
  await p.button('Receiving devices')
  await p.button('They lost a device')
  await p.button('Help lock this device')
  await p.has('Request a lock for Alex?')
  assert.ok(!(await p.js('document.querySelector("[name=confirmed]").validity.valid')))
  await p.click('[name=confirmed]')
  await p.snap('request-lock')
  await p.fill('currentPassword', 'the wrong test passphrase')
  await p.button('Request a lock')
  await p.has('Check your passphrase', 'dialog')
  await p.fill('currentPassword', phrase)
  await p.button('Request a lock')
  await p.has('Lock requested', 'dialog')
  await p.button('Done')
}
test(
  'a chosen helper locks all open copies here once and leaves passphrase recovery',
  onRelay,
  async (t) => {
    const { open, r, url } = await peopleSite(t)
    const a = await open('Alex'),
      b = await open('Billie')
    await connectRelay(a, b, r)
    await remember(a)
    await choose(a)
    const also = await open(null, a.context)
    await help(b)
    for (const p of [a, also]) {
      await p.has('Someone you chose asked to lock this device', '.gate')
      assert.equal(await p.js('document.body.innerText.includes("Unlock with My screen")'), false)
    }
    await a.snap('contact-locked')
    await unlockHere(a)
    await deviceMenu(a)
    await a.button('Sign-in methods')
    await a.has('No quick unlock methods set up', 'dialog')
    await a.closeModal()
    await a.go(url)
    await unlockHere(a)
    await profileOf(b, 'Alex')
    await b.button('Receiving devices')
    await b.button('They lost a device')
    await b.has('Delivery is unconfirmed', 'dialog')
    assert.equal(
      await b.js('document.querySelector("dialog").innerText.includes("Help lock this device")'),
      false,
    )
    await a.clean()
    await b.clean()
  },
)
test(
  'a lock sent while the browser is closed stops a saved login before any private screen opens',
  onRelay,
  async (t) => {
    const { site, open, r, url } = await peopleSite(t)
    const a = await open('Alex')
    const b = await open('Billie')
    await connectRelay(a, b, r)
    await choose(a)
    await a.button('Account and settings')
    await a.button('Automatic lock')
    await a.fill('sessionMode', 'stay')
    await a.fill('idleMinutes', '0')
    await a.fill('currentPassword', phrase)
    await a.button('Save lock time')
    await a.has('Lock time saved', 'dialog')
    await a.close()
    await help(b)
    const back = await tab(site, { context: a.context })
    await back.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `new MutationObserver(() => {
        if (document.querySelector('header .topActions')) sessionStorage.setItem('feedOpened','yes')
      }).observe(document, { subtree: true, childList: true })`,
    })
    await back.go(url)
    await back.has('Someone you chose asked to lock this device', '.gate')
    assert.equal(await back.js('sessionStorage.getItem("feedOpened")'), null)
    assert.deepEqual(
      await back.js(`import('/app/store.js').then(async s=>{
      const v=await s.stored()
      return [v.sessionMode,!!v.loginId,!!await s.savedLogin()]
    })`),
      ['tab', false, false],
    )
    await unlockHere(back)
    await back.go(url + '/index.html')
    await back.has('Welcome back', '.gate')
    await back.clean()
    await b.clean()
  },
)
test(
  'withdrawn permission is visible to the helper and does not lock the owner',
  onRelay,
  async (t) => {
    const { open, r } = await peopleSite(t)
    const a = await open('Alex'),
      b = await open('Billie')
    await connectRelay(a, b, r)
    await choose(a)
    await profileOf(b, 'Alex')
    await b.button('Receiving devices')
    await b.button('They lost a device')
    await b.has('They chose you to help', 'dialog')
    await deviceMenu(a)
    await a.button('Sign-in methods')
    await a.button('Who can lock this device?')
    await a.button('Stop allowing Billie')
    await a.fill('currentPassword', phrase)
    await a.button('Withdraw permission')
    await a.has('Permission withdrawn')
    await b.wait('!document.querySelector("dialog").innerText.includes("Help lock this device")')
    await a.clean()
    await b.clean()
  },
)
test(
  'the original can remove one way to unlock, then lock the linked device without revoking it',
  onRelay,
  async (t) => {
    const { open, r, url } = await peopleSite(t)
    const a = await open('Alex'),
      b = await open()
    await pair(a, b, url)
    await remember(b, secondPhrase)
    await b.button('Account and settings')
    await b.button('Unlock on this device')
    await b.button('Add another way to unlock')
    await b.fill('methodName', 'Second key')
    await b.fill('currentPassword', secondPhrase)
    await b.button('Add this method')
    await b.has('Device remembered')
    await b.closeModal()
    await privateSync(b, a)
    const methods = async () => {
      await deviceMenu(a)
      await a.click('.deviceItem:nth-child(2) .secondary')
      await a.has('Second key', 'dialog')
    }
    await methods()
    await a.snap('manage-other')
    await a.button('Remove this method')
    await a.has('My screen', 'dialog')
    await a.fill('currentPassword', phrase)
    await a.button('Request removal')
    await a.has('Removal requested')
    await a.button('Done')
    await b.has('Your original device removed a way', '.gate')
    assert.equal(await b.js('document.body.innerText.includes("Unlock with My screen")'), false)
    await b.button('Unlock with Second key')
    await b.ready()
    await methods()
    await a.has('No private update from this device', 'dialog')
    await a.closeModal()
    await privateSync(b, a)
    await methods()
    await a.has('included the request', 'dialog')
    assert.equal(
      await a.js('document.querySelector("dialog").innerText.includes("My screen")'),
      false,
    )
    await a.button('Request a lock')
    await a.fill('currentPassword', phrase)
    await a.button('Request a lock')
    await a.has('Lock requested')
    await b.has('Your original device asked to lock this one', '.gate')
    assert.equal(await b.js('document.body.innerText.includes("Unlock with Second key")'), false)
    await unlockHere(b, secondPhrase)
    assert.equal([...r.net.devices.values()][0].state, 'active')
    assert.equal(JSON.stringify([...r.net.events.values()]).includes('Second key'), false)
    await a.clean()
    await b.clean()
  },
)

test(
  'a friend can identify and lock one linked device without seeing the private name',
  onRelay,
  async (t) => {
    const { open, r, url } = await peopleSite(t)
    const a = await open('Alex'),
      b = await open('Billie'),
      linked = await open()
    await connectRelay(a, b, r)
    await pair(a, linked, url)
    await deviceMenu(linked)
    await linked.click('.deviceItem:nth-child(2) .secondary')
    await linked.button('Who can lock this device?')
    await linked.has('Linked device 1', 'dialog')
    await linked.js('document.querySelector("[name=helper]").selectedIndex=1')
    await linked.button('Review permission')
    await linked.fill('currentPassword', secondPhrase)
    await linked.button('Allow one lock')
    await linked.has('Permission saved')
    const note = await linked.js('document.querySelector("[name=lockNote]").value')
    assert.match(note, /Living room laptop/)
    assert.match(note, /Linked device 1/)
    assert.ok(!note.includes(secondPhrase))
    await linked.button('Done')
    await profileOf(b, 'Alex')
    await b.button('Help lock a device')
    await b.has('Linked device 1', 'dialog')
    assert.ok(
      !(await b.js('document.querySelector("dialog").innerText.includes("Living room laptop")')),
    )
    await b.button('Help lock this device')
    await b.click('[name=confirmed]')
    await b.fill('currentPassword', phrase)
    await b.button('Request a lock')
    await b.has('Lock requested')
    await linked.has('Someone you chose', '.gate')
    await unlockHere(linked, secondPhrase)
    await privateSync(linked, a)
    await deviceMenu(a)
    await a.click('.deviceItem:nth-child(2) .secondary')
    await a.has('included the request', 'dialog')
    await a.has('Living room laptop', 'dialog')
    await a.clean()
    await b.clean()
    await linked.clean()
  },
)

test(
  'check a saved method without signing out, approve a device with it and require a passphrase when the service is unreachable',
  onRelay,
  async (t) => {
    const { open, url } = await peopleSite(t)
    const a = await open('Sasha'),
      b = await open()
    await remember(a)
    await deviceMenu(a)
    await a.button('Sign-in methods')
    await a.button('Try it now')
    await a.has('It worked.', 'dialog')
    await a.closeModal()
    await pair(a, b, url)
    await a.button('Account and settings')
    await a.button('Lock this device')
    await a.has('Welcome back', '.gate')
    await a.js('window.fetch=async()=>{throw new TypeError("Test service unavailable")};true')
    await a.button('Unlock with My screen')
    await a.has('Couldn’t check for a lock or removal', '.gate')
    await unlockHere(a)
    await a.clean()
  },
)
