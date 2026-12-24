// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './browser.mjs'
import { tab, phrase } from './flows.mjs'
import { localSite, redirectLocal, localOnly } from './rendezvous.mjs'
import { cleanReport, formatReport } from '../docs/app/diagnostics.js'

test('reports accept only known steps and bounded numbers, never untrusted free text', () => {
  const report = {
    v: 1,
    release: 84,
    browser: 1,
    major: 143,
    os: 1,
    ms: 3087,
    state: { methods: 1, user: 'secret', links: 'secret' },
    steps: [
      [10, 'start', ''],
      [20, 'createKey', 'NotAllowedError'],
    ],
    secret: 'secret',
  }
  assert.deepEqual(cleanReport(report).state, { methods: 1 })
  assert.ok(!JSON.stringify(cleanReport(report)).includes('secret'))
  assert.ok(!formatReport(report).includes('secret'))
  for (const step of [
    [0, '__proto__', 'ok'],
    [0, 'start', 'secret'],
    [0, 'gate', 'ok', 'secret'],
    ['123', 'start', 'ok'],
    [-12, 'gate', 'ok'],
  ])
    assert.equal(cleanReport({ ...report, steps: [step] }), undefined)
  assert.equal(cleanReport({ ...report, steps: Array(201).fill([0, 'gate', 'ok']) }), undefined)
})
test('local recording survives lock, expires and never saves profile or form contents', async (t) => {
  const site = await fixture(t)
  const p = await tab(site, { width: 340, height: 740 })
  await p.enroll('Private display name')
  await p.button('Account and settings')
  await p.button('Troubleshooting')
  await p.has('Record on this device', '.diagnosticWindow')
  await p.button('Record on this device')
  await p.has('Recording here', '.debugBadge')
  await p.button('Lock this device')
  await p.has('Welcome back', '.gate')
  await p.fill('password', 'not for the report')
  await p.button('Unlock')
  await p.has('Check your passphrase', '#unlockProblem')
  const contents = await p.js('sessionStorage.getItem("302-diagnostic-tab-v1")')
  assert.ok(
    contents.includes('password') &&
      !contents.includes('not for the report') &&
      !contents.includes('Private display name') &&
      !contents.includes(phrase),
  )
  await p.button('Stop recording')
  await p.click('.gate .unlockHelp summary')
  await p.button('Troubleshooting')
  await p.has('Stopped.', '.diagnosticWindow')
  await p.button('Clear report')
  assert.equal(await p.js('sessionStorage.getItem("302-diagnostic-tab-v1")'), null)
  await p.button('Record on this device')
  await p.js(
    'const now=Date.now(); Date.now=()=>now+31*60000; document.dispatchEvent(new Event("visibilitychange"));true',
  )
  assert.equal(await p.js('sessionStorage.getItem("302-diagnostic-tab-v1")'), null)
  await p.clean()
})

test(
  'a consenting phone streams only diagnostics to a profile-free viewer, across locks, until stopped',
  localOnly,
  async (t) => {
    const site = await localSite(t)
    const viewer = await tab(site, { startPath: '/#diagnostic-viewer' }),
      phone = await tab(site, { width: 360, height: 770 })
    for (const p of [viewer, phone]) await redirectLocal(p)
    await viewer.button('Start viewer')
    await viewer.has('Waiting for the other screen')
    const url = await viewer.js('document.querySelector("[name=viewerLink]").value')
    assert.ok(url.includes('#diagnostics='))
    await phone.enroll('Test only name')
    await phone.js('location.hash=' + JSON.stringify(new URL(url).hash) + ';true')
    await phone.has('Share troubleshooting live?', '.diagnosticWindow')
    assert.equal(await phone.js('location.hash'), '')
    assert.equal(
      await phone.js('document.querySelector(".debugCode").innerText'),
      await viewer.js('document.querySelector(".debugCode").innerText'),
    )
    await phone.snap('share-diagnostics')
    assert.equal(await phone.js('sessionStorage.getItem("302-diagnostic-tab-v1")'), null)
    await phone.button('Start sharing')
    assert.equal(await viewer.js('document.querySelector(".debugReport").textContent'), '')
    await phone.click('[name=agree]')
    await phone.button('Start sharing')
    await viewer.wait(
      'document.querySelector(".debugReport").textContent.includes("Original device")',
      18000,
    )
    await phone.button('Account and settings')
    await phone.button('Remember this device')
    await phone.fill('currentPassword', 'keep this out of logs')
    await phone.button('Remember this device')
    await phone.has('Check your passphrase', 'dialog [role=alert]')
    await viewer.has('Save sign-in method · failed', '.debugReport')
    await phone.closeModal()
    await phone.button('Account and settings')
    await phone.button('Lock this device')
    await phone.has('Welcome back', '.gate')
    await viewer.wait(
      'document.querySelector(".debugReport").textContent.includes("Unlock screen")',
      18000,
    )
    await phone.fill('password', phrase)
    await phone.button('Unlock')
    await phone.ready()
    await viewer.has('Unlock by passphrase · ok', '.debugReport')
    await viewer.snap('live-diagnostics')
    const text = await viewer.js('document.querySelector(".debugReport").textContent')
    for (const part of [
      phrase,
      'Test only name',
      'keep this out of logs',
      'llap:',
      'credential',
      'http:',
    ])
      assert.ok(!text.includes(part))
    await phone.button('Stop sharing')
    await viewer.has('Waiting for the other screen')
    await phone.button('Account and settings')
    await phone.button('Devices')
    assert.equal(await phone.js('sessionStorage.getItem("302-diagnostic-destination")'), null)
    assert.equal(await viewer.js('document.querySelector(".debugReport").textContent'), text)
    assert.equal(
      await viewer.js('indexedDB.databases().then(items=>items.some(d=>d.name==="keyval-store"))'),
      false,
    )
    await viewer.button('Close viewer')
    await viewer.clean()
    await phone.clean()
  },
)
