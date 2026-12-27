// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
import { tab, phrase, connect } from './flows.mjs'
import { unlockHere } from './people-site.mjs'
import { inboxSite } from './inbox-site.mjs'
import { createViewer, fetchReport, viewerWords } from '../scripts/delivery-viewer.mjs'
import { helpPrefix, sealReport, readReport, readHelpLink } from '../docs/app/delivery-report.js'

const link = ({ box, until }) => helpPrefix + box + '.' + until
const watching = 'document.querySelector(".helpBadge")?.checkVisibility()'
async function ready(p, key) {
  await p.has('Share delivery checks?', 'dialog')
  await p.wait('document.querySelectorAll("dialog .wordList b").length===8')
  assert.deepEqual(
    await p.js('[...document.querySelectorAll("dialog .wordList b")].map(b=>b.textContent)'),
    await viewerWords(key.viewer),
  )
  assert.equal(await p.js('location.hash'), '')
  assert.equal(await p.js(watching), false)
  await p.button('Share delivery checks')
  assert.equal(await p.js(watching), false)
  await p.click('dialog [name=agree]')
  await p.button('Share delivery checks')
  await p.wait(watching)
}
test('a delivery report needs consent after unlock, resumes and stops, never includes a profile or messages', async (t) => {
  const { site, endpoint, files } = await inboxSite(t)
  const key = await createViewer()
  const read = () => fetchReport(key, endpoint, site.url)
  const a = await tab(site, { width: 360, height: 760 })
  const b = await tab(site)
  await a.enroll('Private name')
  await b.enroll('Private friend')
  await connect(a, b)
  await b.button('Messages')
  await b.button('Message')
  await b.fill('text', 'Do not collect this')
  await b.button('Send message')
  await a.button('Messages')
  await a.wait('document.querySelector("main").innerText.includes("Do not collect this")', 12000)
  await a.close()
  const p = await tab(site, {
    context: a.context,
    startPath: '/?before',
    width: 360,
    height: 760,
  })
  // The app clears the fragment at startup, before go() can assert the full URL.
  await p.send('Page.navigate', { url: site.url + '/' + link(key.viewer) })
  await p.wait(
    "!location.search && !location.hash && !!document.querySelector('.gate [name=password]')",
  )
  await p.has('Welcome back')
  assert.equal(await read(), undefined)
  await unlockHere(p)
  await ready(p, key)
  await p.button('Sharing delivery checks')
  await p.has('Sharing delivery checks', 'dialog')
  await p.has('Last shared at', '.lastShared')
  await p.closeModal()
  const report = await read()
  assert.ok(report?.delivery)
  assert.equal(report.links, 1)
  assert.equal(report.inbound, 1)
  for (const secret of [
    'Private name',
    'Private friend',
    phrase,
    'Do not collect this',
    key.boxKey,
  ]) {
    assert.ok(!JSON.stringify(report).includes(secret))
    for (const content of await files()) assert.ok(!content.includes(secret))
  }
  await assert.rejects(() => sealReport(key.viewer, { ...report, text: 'Private' }))
  const encrypted = await sealReport(key.viewer, report)
  const otherViewer = await createViewer()
  await assert.rejects(() => readReport(otherViewer, encrypted))
  assert.ok(!readHelpLink(link({ ...key.viewer, until: Date.now() - 1 })))
  await p.close()
  const reopened = await tab(site, { context: a.context })
  await unlockHere(reopened)
  await reopened.wait(watching)
  await reopened.button('Stop sharing')
  await reopened.wait('!' + watching)
  await reopened.close()
  const stopped = await tab(site, { context: a.context })
  await unlockHere(stopped)
  assert.equal(await stopped.js(watching), false)
  await stopped.clean()
  await b.clean()
})

test('a link can be declined, private mode stops sharing and expiry ends the next invitation', async (t) => {
  const { site, files } = await inboxSite(t)
  const p = await tab(site)
  await p.enroll('New profile')
  const key = await createViewer()
  const offer = () => p.js('location.hash=' + JSON.stringify(link(key.viewer)) + ';true')
  await offer()
  await p.button('Cancel')
  await p.wait('!document.querySelector("dialog[open]")')
  assert.equal(await p.js(watching), false)
  assert.equal((await files()).length, 0)
  await offer()
  await ready(p, key)
  await p.button('Account and settings')
  await p.click('dialog .presets [data-choice=private]')
  await p.has('Share delivery checks', 'dialog .presetChanges')
  await p.click('dialog .stack > .primary')
  await p.wait('!' + watching)
  await p.closeModal()
  await offer()
  await ready(p, key)
  await p.js(
    'Date.now=()=>' +
      (key.viewer.until + 1) +
      ';document.dispatchEvent(new Event("visibilitychange"));true',
  )
  await p.wait('!' + watching)
  await p.clean()
})
