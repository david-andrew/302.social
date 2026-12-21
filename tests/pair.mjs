// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
export const secondPhrase = 'another separate passphrase for a test'
const words = async (p) => {
  await p.wait('document.querySelectorAll(".wordList b").length===8')
  return p.js('[...document.querySelectorAll(".wordList b")].map(b=>b.innerText)')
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
export async function pair(a, b, relay = '', restricted = false) {
  await b.button('I have a profile')
  await b.button('Link this device')
  const first = await words(b)
  await b.snap('device-request')
  const request = await code(b)
  assert.ok(request.startsWith('llap:device:1:'))
  await deviceMenu(a)
  await a.button('Add device')
  await paste(a, 'device request', request)
  assert.deepEqual(await words(a), first)
  await a.fill('label', 'Living room laptop')
  await a.button('Approve my device')
  assert.ok(await a.js('!document.querySelector("[name=matches]").validity.valid'))
  await a.click('[name=matches]')
  await a.button('Approve my device')
  await a.has('Open this approval', 'dialog')
  const second = await words(a)
  assert.notDeepEqual(first, second)
  const file = await code(a)
  assert.ok(file.startsWith('llap:private:1:'))
  assert.ok(!file.includes('Living room laptop'))
  await paste(b, 'approval', file)
  await b.has('Is this your profile?', 'dialog')
  assert.deepEqual(await words(b), second)
  await b.snap('device-confirm')
  await b.click('[name=matches]')
  await b.fill('password', secondPhrase)
  if (relay) {
    await b.js('document.querySelector("form .localSetup").open=true')
    await b.fill('relay', relay)
    if (restricted) await b.click('[name=restricted]')
    await b.click('[name=publish]')
  }
  await b.button('Finish linking')
  await b.ready()
  await a.button('Done')
  await a.has('Living room laptop', 'dialog')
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
