// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { saveBackup } from './backup.mjs'
import { fixture } from './browser.mjs'
import { tab, phrase } from './flows.mjs'

test('the guide checks this browser only on request, without creating a login or opening a profile', async (t) => {
  const site = await fixture(t)
  const p = await site.page({ path: null, width: 320, height: 740 })
  await p.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.queries = 0
      window.logins = 0
      navigator.credentials.get = navigator.credentials.create = () => ++logins
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => { ++queries; return true }
      PublicKeyCredential.getClientCapabilities = async () => { ++queries; return {'extension:prf':true} }
    `,
  })
  await p.go('/guide.html#unlock')
  await p.wait('!document.querySelector("#unlockCheck").hidden')
  assert.equal(await p.js('queries'), 0)
  const check = async (text) => {
    await p.click('#unlockCheck button')
    await p.wait(
      'document.querySelector("#unlockResult").innerText.includes(' + JSON.stringify(text) + ')',
    )
  }
  await check('supports unlocking encrypted data')
  assert.equal(await p.js('queries'), 2)
  await p.snap('check-this-browser')
  await p.js("PublicKeyCredential.getClientCapabilities = async () => ({'extension:prf':false})")
  await check('can’t unlock encrypted data this way')
  await p.js(
    'PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => false; PublicKeyCredential.getClientCapabilities = undefined',
  )
  await check('A separate security key may still work')
  await p.js(
    'PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => { throw Error() }',
  )
  await check('didn’t say whether it can use your screen lock')
  await p.js('window.PublicKeyCredential = undefined')
  await check('You can use your passphrase')
  assert.equal(await p.js('logins'), 0)
  assert.equal(await p.js('localStorage.length'), 0)
  assert.equal(await p.js('indexedDB.databases().then(dbs=>dbs.length)'), 0)
  assert.equal(
    await p.js('document.documentElement.scrollWidth - document.documentElement.clientWidth'),
    0,
  )
  assert.deepEqual(site.errors, [])
})

async function device(t, options = {}) {
  const site = await fixture(t)
  const p = await tab(site, { width: 320, height: 710 })
  // Chromium requires a domain for WebAuthn, including on loopback.
  await p.go(site.url.replace('127.0.0.1', 'localhost'))
  await p.send('WebAuthn.enable')
  const { authenticatorId } = await p.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      automaticPresenceSimulation: true,
      isUserVerified: true,
      hasPrf: true,
      ...options,
    },
  })
  await p.enroll('Casey')
  return { p, authenticatorId, site }
}
async function settings(p, name = 'Remember this device') {
  await p.button('Account and settings')
  await p.button(name)
}
const locked = (p) => p.has('Welcome back', '.gate')
const saved = (expr) =>
  'import("/app/store.js").then(async store=>{const v=await store.stored();return ' + expr + '})'
test('a verified screen lock unlocks a local profile, can be removed and leaves passphrase access', async (t) => {
  const { p } = await device(t)
  await settings(p)
  await p.snap('remember')
  await p.fill('currentPassword', 'incorrect current passphrase')
  await p.button('Remember this device')
  await p.has('Check your passphrase', 'dialog [role=alert]')
  assert.equal(await p.js(saved('!!v.passkey')), false)
  await p.fill('currentPassword', phrase)
  await p.click('dialog .localSetup summary')
  await p.fill('idleMinutes', '1')
  await p.button('Remember this device')
  await p.has('Device remembered', 'dialog h2')
  assert.deepEqual(
    await p.js(saved('[v.passkey.binding.algorithm,v.passkey.binding.eligible,v.idleMinutes]')),
    [-7, false, 1],
  )
  await p.button('Done')
  await p.button('Lock this device')
  await locked(p)
  await p.button('Unlock with this device')
  await p.ready()
  await p.js(
    "(()=>{const time=Date.now();Date.now=()=>time+61000;document.dispatchEvent(new Event('visibilitychange'))})()",
  )
  await locked(p)
  await p.snap('quick-unlock')
  assert.equal(
    await p.js('document.querySelector(".gate [name=password]").checkVisibility()'),
    false,
  )
  await p.click('.usePassword summary')
  await p.fill('password', phrase)
  await p.button('Unlock')
  await p.ready()
  await settings(p, 'Unlock on this device')
  await p.button('Turn off quick unlock')
  await p.fill('currentPassword', phrase)
  await p.button('Turn off quick unlock')
  await p.has('Quick unlock is off', 'dialog')
  assert.equal(await p.js(saved('!!v.passkey')), false)
  await p.go(await p.js('location.href'))
  await locked(p)
  assert.ok(!(await p.js('document.body.innerText.includes("Unlock with this device")')))
  await p.fill('password', phrase)
  await p.button('Unlock')
  await p.ready()
  await p.clean()
})
test('a separate security key can be selected, checked and used with sync disabled', async (t) => {
  const { p } = await device(t, { transport: 'usb' })
  await settings(p)
  await p.js("document.querySelector('dialog details').open=true")
  await p.fill('attachment', 'cross-platform')
  await p.click('[name=single]')
  await p.fill('currentPassword', phrase)
  await p.button('Remember this device')
  await p.has('Device remembered', 'dialog h2')
  assert.deepEqual(await p.js(saved('[v.passkey.binding.attachment,v.passkey.binding.eligible]')), [
    'cross-platform',
    false,
  ])
  await p.button('Done')
  await p.button('Lock this device')
  await locked(p)
  await p.button('Unlock with your key')
  await p.ready()
  await settings(p, 'Devices')
  await p.button('Sign-in methods')
  await p.has('Security key or phone', 'dialog')
  await p.button('Try it now')
  await p.has('It worked.', 'dialog')
  await p.clean()
})
test('a credential that can sync needs explicit compatibility with the selected policy', async (t) => {
  const { p } = await device(t, { defaultBackupEligibility: true, defaultBackupState: true })
  await settings(p)
  await p.js("document.querySelector('dialog details').open=true")
  await p.click('[name=single]')
  await p.fill('currentPassword', phrase)
  await p.button('Remember this device')
  await p.has('This credential can sync', 'dialog [role=alert]')
  assert.equal(await p.js(saved('!!v.passkey')), false)
  await p.click('[name=single]')
  await p.button('Remember this device')
  await p.has('Your provider can copy this way to unlock', 'dialog')
  await p.button('Done')
  await p.button('Lock this device')
  await locked(p)
  await p.button('Unlock with this device')
  await p.ready()
  await p.clean()
})
test('registration without local decryption support never replaces the passphrase', async (t) => {
  const { p } = await device(t, { hasPrf: false })
  await settings(p)
  await p.fill('currentPassword', phrase)
  await p.button('Remember this device')
  await p.has('Your provider didn’t supply the key', 'dialog [role=alert]')
  assert.equal(await p.js(saved('!!v.passkey')), false)
  await p.has('Your login was saved. Setup isn’t finished.', 'dialog [role=alert]')
  await p.button('Save a browser key')
  assert.ok(await p.js('document.querySelector("[name=browserKeyConsent]").validity.valueMissing'))
  await p.button('Choose a different provider')
  assert.ok(await p.js('document.querySelector("dialog .localSetup").open'))
  await p.closeModal()
  await p.button('Account and settings')
  await p.button('Lock this device')
  await locked(p)
  assert.equal(await p.js(saved('!!v.passkey')), false)
  await p.clean()
})

test('a provider without encrypted unlock can verify a separate browser key with explicit permission', async (t) => {
  const { p, authenticatorId, site } = await device(t, { hasPrf: false })
  await settings(p)
  await p.fill('currentPassword', phrase)
  await p.button('Remember this device')
  await p.has('Use a key saved in this browser?', 'dialog')
  await p.snap('device-browser-key')
  await p.click('[name=browserKeyConsent]')
  await p.button('Save a browser key')
  await p.has('Device remembered', 'dialog h2')
  await p.has('This browser holds the key', 'dialog')
  await p.has('Automatic lock · Only when I close this tab', 'dialog')
  await p.button('Try it now')
  await p.has('It worked.', 'dialog')
  await p.snap('device-browser-saved')
  const { credentials } = await p.send('WebAuthn.getCredentials', { authenticatorId })
  assert.equal(credentials.length, 1)
  assert.deepEqual(
    await p.js(
      saved('[v.passkey.browserKey.extractable,v.passkey.browserKey.algorithm.name,!!v.loginId]'),
    ),
    [false, 'AES-GCM', false],
  )
  await p.button('Done')
  await p.closeModal()
  const content = await readFile(await saveBackup(site, p), 'utf8')
  assert.ok(
    !content.includes('browserKey') && !content.includes(await p.js(saved('v.passkey.credential'))),
  )
  await p.button('Account and settings')
  await p.button('Lock this device')
  await locked(p)
  // Hold the device prompt open until we cancel it, then retry with the saved method.
  await p.js(`{const get=navigator.credentials.get.bind(navigator.credentials)
    navigator.credentials.get=()=>new Promise((_,reject)=>{
      window.cancelPrompt=()=>{navigator.credentials.get=get;reject(new DOMException('cancelled','NotAllowedError'))}
    }); true}`)
  const button = 'document.querySelector(".gate button.primary")'
  const color = 'getComputedStyle(' + button + ').color'
  const idleColor = await p.js(color)
  const motion = (value) =>
    p.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value }],
    })
  await motion('no-preference')
  await p.click('.gate button.primary')
  await p.wait('!!window.cancelPrompt')
  assert.equal(await p.js(button + '.innerText'), 'Unlocking…')
  assert.ok(await p.js(button + `.matches(':disabled[aria-busy="true"]')`))
  const animation = 'getComputedStyle(' + button + ', "::before").animationName'
  assert.notEqual(await p.js(animation), 'none')
  await p.snap('unlock-pending')
  await motion('reduce')
  assert.equal(await p.js(animation), 'none')
  assert.equal(await p.js(button + '.innerText'), 'Unlocking…')
  // A touch can leave :hover active for the whole wait.
  assert.equal(await p.js(color), idleColor)
  await p.js('cancelPrompt()')
  await p.wait('!document.querySelector("#unlockProblem").hidden')
  await locked(p)
  assert.ok(await p.js('document.querySelector(".gate button .i-Fingerprint")?.checkVisibility()'))
  await p.button('Unlock with this device')
  await p.ready()
  await settings(p, 'Unlock on this device')
  await p.button('Turn off quick unlock')
  await p.fill('currentPassword', phrase)
  await p.button('Turn off quick unlock')
  await p.has('Quick unlock is off', 'dialog')
  assert.equal(await p.js(saved('!!v.passkey')), false)
  await p.clean()
})

test('two named sign-in methods can be removed independently', async (t) => {
  const { p } = await device(t)
  await settings(p)
  await p.fill('methodName', 'Home screen')
  await p.fill('currentPassword', phrase)
  await p.button('Remember this device')
  await p.has('Device remembered')
  await p.button('Done')
  await p.button('Unlock on this device')
  await p.button('Add another way to unlock')
  await p.fill('methodName', 'home SCREEN')
  await p.fill('currentPassword', phrase)
  await p.button('Add this method')
  await p.has('Choose a different short name', 'dialog [role=alert]')
  await p.fill('methodName', 'Spare key')
  await p.fill('currentPassword', phrase)
  await p.button('Add this method')
  await p.has('Device remembered')
  await p.button('Done')
  await p.button('Lock this device')
  await locked(p)
  await p.has('Unlock with Home screen')
  await p.button('Unlock with Spare key')
  await p.ready()
  await settings(p, 'Unlock on this device')
  await p.button('Remove Home screen')
  await p.has('Current passphrase')
  await p.fill('currentPassword', phrase)
  await p.button('Remove this method')
  await p.has('Method removed')
  await p.button('Done')
  await p.button('Lock this device')
  await locked(p)
  assert.equal(await p.js('document.body.innerText.includes("Unlock with Home screen")'), false)
  await p.button('Unlock with Spare key')
  await p.ready()
  await p.clean()
})
