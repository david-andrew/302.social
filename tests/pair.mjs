// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import { phrase } from './flows.mjs'
export const secondPhrase = 'another separate passphrase for a test'
const words = async (p) => {
  await p.wait('document.querySelectorAll("dialog[open] .wordList b").length===8')
  return p.js('[...document.querySelectorAll("dialog[open] .wordList b")].map(b=>b.innerText)')
}
export const code = (p) => p.js('document.querySelector("[name=deviceCode]").value')
export async function paste(p, kind, text) {
  await p.wait('!!document.querySelector(".deviceInput details")')
  await p.js('document.querySelector(".deviceInput details").open=true')
  await p.fill('incoming', text)
  await p.button('Open pasted ' + kind)
}
export async function deviceMenu(p) {
  await p.button('Account and settings')
  await p.button('Devices')
}
export async function openSync(p) {
  await deviceMenu(p)
  await p.button('Sync my devices')
}
export async function waitForSync(p, label, timeout = 15000) {
  await openSync(p)
  await p.wait(
    'document.querySelector("dialog .syncDevices b")?.textContent===' + JSON.stringify(label),
    timeout,
  )
  await p.closeModal()
  assert.doesNotMatch(
    await p.js('document.querySelector("main").innerText'),
    /Waiting for pickup|Saved on both devices|Exchange updates ↗|Saved in this browser/,
  )
}
export async function checkLocalProfile(p) {
  await p.ready()
  assert.doesNotMatch(
    await p.js('document.querySelector("main").innerText'),
    /Saved in this browser|Exchange updates ↗/,
  )
  await p.button('Account and settings')
  await p.button('Shared relay')
  await p.has('Saved in this browser', 'dialog')
  await p.closeModal()
}
export async function pair(
  a,
  b,
  relay = '',
  restricted = false,
  { share = true, connect = true, name = 'Living room laptop', duplicate } = {},
) {
  await b.button('I have a profile')
  await b.button('Link this device')
  await b.has('Compare words', 'dialog')
  await b.snap('device-request')
  const request = await code(b)
  assert.ok(request.startsWith('llap:device:1:'))
  await deviceMenu(a)
  await a.button('Add device')
  await paste(a, 'device request', request)
  await b.button('Compare words')
  const first = await words(b)
  assert.deepEqual(await words(a), first)
  assert.equal(
    await a.js(
      '!!document.querySelector("dialog [name=label], dialog [name=currentPassword], dialog [type=submit]")',
    ),
    false,
  )
  await a.button('All eight words match')
  await a.fill('label', duplicate ?? name)
  if (relay) {
    await a.has(relay, '.serviceOffer')
    assert.equal(await a.js('document.querySelector("[name=includeService]").checked'), true)
    if (!share) await a.click('[name=includeService]')
  } else assert.equal(await a.js('!!document.querySelector("[name=includeService]")'), false)
  if (!(await a.js('!!document.querySelector("[name=confirmMethod]")')))
    await a.fill('currentPassword', phrase)
  await a.button('Approve my device')
  if (duplicate) {
    await a.has('Another device uses that name', 'dialog')
    await a.fill('label', name)
    await a.button('Approve my device')
  }
  await a.has('Open this approval', 'dialog')
  const file = await code(a)
  assert.ok(file.startsWith('llap:private:1:'))
  assert.ok(!file.includes(name))
  if (relay) {
    assert.ok(!file.includes(relay))
    assert.ok(!request.includes(relay))
    // Count only requests by this new profile. The original stays online.
    await b.js(`(() => {
      const send = window.fetch
      window.serviceRequests = 0
      window.fetch = function(resource,...args) {
        const address = new URL(resource.url ?? resource, document.baseURI)
        if (address.origin === ${JSON.stringify(relay)} && address.pathname.startsWith('/v1/'))
          window.serviceRequests++
        return send.call(this, resource,...args)
      }
    })()`)
  }
  await paste(b, 'approval', file)
  await b.has('Is this your profile?', 'dialog')
  await a.button('Compare new words')
  const second = await words(a)
  assert.notDeepEqual(first, second)
  assert.deepEqual(await words(b), second)
  await b.snap('device-confirm')
  assert.equal(
    await b.js('!!document.querySelector("dialog [name=password], dialog [type=submit]")'),
    false,
  )
  await b.button('All eight words match')
  await b.fill('password', secondPhrase)
  if (relay && share) {
    await b.has(relay, '.deviceDelivery')
    await b.has(restricted ? 'Only people admitted' : 'Anyone with this address', '.deviceDelivery')
    assert.equal(await b.js('!!document.querySelector("[name=relay]")'), false)
    await b.button('Finish linking')
    assert.equal(
      await b.js('document.querySelector("[name=delivery]").validity.valueMissing'),
      true,
    )
    await b.js('document.querySelector(".deviceDelivery").scrollIntoView({block:"center"})')
    await b.snap('device-service')
    await b.click(connect ? '[name=delivery][value=connect]' : '[name=delivery][value=local]')
  } else if (relay) {
    assert.equal(await b.js('!!document.querySelector(".deviceDelivery")'), false)
    assert.ok(
      !(await b.js(
        'document.querySelector("dialog").innerText.includes(' + JSON.stringify(relay) + ')',
      )),
    )
    await b.js('document.querySelector("form .localSetup").open=true')
    await b.fill('relay', relay)
    if (restricted) await b.click('[name=restricted]')
    await b.click('[name=publish]')
  }
  if (relay) assert.equal(await b.js('window.serviceRequests'), 0)
  await b.button('Finish linking')
  await b.ready()
  if (relay) assert.equal((await b.js('window.serviceRequests')) > 0, connect)
  await a.button('Done')
  await a.has(name, 'dialog')
  await a.snap('devices')
  await a.closeModal()
}
export async function privateSync(a, b) {
  await deviceMenu(a)
  await a.button('Send update')
  await a.button('Prepare update')
  await a.has('Update ready', 'dialog')
  const file = await code(a)
  await a.closeModal()
  await deviceMenu(b)
  await b.button('Receive private update')
  await paste(b, 'private update', file)
  await b.has('Devices synced', 'dialog')
  await b.closeModal()
  return file
}
