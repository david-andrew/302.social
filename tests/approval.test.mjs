// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { localTLS as localOrigins } from './tls.mjs'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture } from './browser.mjs'
import { tab, phrase, connect } from './flows.mjs'
import { authenticator, onRelay } from './people-site.mjs'
import { serve } from '../server.mjs'
import { readTransferText } from '../docs/protocol/transfer.js'

const example = new URL('../../llap/examples/browser.html', import.meta.url)
const localTLS = async (t, pages) => {
  const { instance, provider, site } = await localOrigins(t, pages)
  const requester = await instance(async (req, res) => {
    if (req.url === '/examples/browser.html' || req.url === '/examples/browser.js') {
      const html = req.url.endsWith('.html')
      res.writeHead(200, {
        'Content-Type': html ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8',
      })
      return res.end(await readFile(html ? example : new URL('browser.js', example)))
    }
    if (req.url === '/favicon.ico') return res.writeHead(204).end()
    return serve(req, res)
  })
  return { instance, provider, site, requester }
}

async function request(site, client) {
  const pages = async () => (await site.call('Target.getTargets')).targetInfos
  const old = new Set((await pages()).map((p) => p.targetId))
  await client.click('#request')
  for (let i = 0; i < 120; i++) {
    const target = (await pages()).find(
      (p) => p.type === 'page' && p.openerId && !old.has(p.targetId),
    )
    if (target)
      return site.page({ context: client.context, path: null, target, width: 420, height: 815 })
    await delay(25)
  }
  throw Error('No approval window. ' + (await client.js('document.body.innerText')))
}
test(
  'two HTTPS origins exchange a one-time account proof only after separate unlock and consent',
  { skip: !existsSync(example) },
  async (t) => {
    const { site, provider, requester } = await localTLS(t)
    const profile = await tab(site)
    await profile.go(provider + '/')
    await profile.enroll('Drew')
    await profile.button('Account and settings')
    const id = await profile.js('document.querySelector("dialog .selectable").textContent')
    await profile.closeModal()
    const client = await site.page({
      context: profile.context,
      path: requester + '/examples/browser.html',
    })
    await client.js('document.querySelector("#provider").value=' + JSON.stringify(provider))
    const first = await request(site, client)
    await first.wait(
      'document.querySelector(".proofOrigin")?.innerText===' + JSON.stringify(requester),
    )
    assert.equal(await first.js('location.hash'), '')
    await first.click('button.secondary')
    await client.wait('document.querySelector("#result").innerText.includes("No proof shared")')
    const other = await request(site, client)
    await other.wait('!!document.querySelector("[name=password]")')
    await other.snap('approval')
    await other.js('document.querySelector("[name=password]").value=' + JSON.stringify(phrase))
    await other.click('button[type=submit]')
    await other.wait('document.querySelector("h1")?.innerText==="Share a proof?"')
    await other.snap('approval-confirm')
    assert.equal(
      await client.js('document.querySelector("#result").innerText'),
      'Waiting for your approval…',
    )
    assert.equal(await other.js('document.querySelector(".selectable").textContent'), id)
    assert.equal(await other.js('!!document.querySelector("input[type=password]")'), false)
    await other.click('button.primary')
    await client.wait('document.querySelector("#result").innerText.includes("Signature verified.")')
    assert.equal(await client.js('document.querySelector("output#result code").textContent'), id)
    assert.ok(!(await client.js('document.body.innerText.includes("Drew")')))
    const neighbor = await tab(site)
    await neighbor.go(provider + '/')
    await neighbor.enroll('Jules')
    await connect(profile, neighbor)
    await site.call('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: site.profile,
      eventsEnabled: true,
      browserContextId: neighbor.context,
    })
    await neighbor.button('Account and settings')
    await neighbor.button('Exchange updates')
    const saving = site.events.length
    await neighbor.button('Save update')
    const download = await site.download(saving)
    assert.equal(download.suggestedFilename, '302-update.llap')
    const file = download.filePath ?? join(site.profile, download.suggestedFilename)
    const { root } = await client.send('DOM.getDocument')
    const { nodeId } = await client.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: '#history',
    })
    await client.send('DOM.setFileInputFiles', { nodeId, files: [file] })
    await client.wait('document.querySelector("#root").textContent.includes("Jules")')
    async function unlock() {
      const popup = await request(site, client)
      await popup.wait('!!document.querySelector("[name=password]")')
      await popup.js('document.querySelector("[name=password]").value=' + JSON.stringify(phrase))
      await popup.click('button[type=submit]')
      await popup.wait('document.querySelector("h1")?.innerText==="Share a proof?"')
      return popup
    }
    const withPath = await unlock()
    await withPath.click('button.primary')
    await client.wait(
      'document.querySelector("#result").textContent.includes("1 link from your starting profile")',
    )
    await client.wait('document.querySelector("#result").textContent.includes("Meets your rule.")')
    await client.js(
      'document.querySelector("#minimum").value="2"; document.querySelector("#days").value="90"',
    )
    const stricter = await unlock()
    await stricter.click('button.primary')
    await client.wait(
      'document.querySelector("#result").textContent.includes("Too few separate paths")',
    )
    assert.equal(await client.js('document.querySelector("output#result code").textContent'), id)
    await unlock()
    await profile.button('Account and settings')
    await profile.button('Lock this device')
    await client.wait('document.querySelector("#result").innerText.includes("No proof shared")')
    await profile.has('Welcome back')
    await profile.clean()
  },
)

test(
  'the isolated proof window cannot use quick unlock when a service check would be required',
  { skip: onRelay.skip || !existsSync(example) },
  async (t) => {
    const { relay } = await import('../../llap/protocol/relay.js')
    const r = await relay(':memory:')
    t.after(() => r.close())
    const { site, provider, requester } = await localTLS(t, (req, res) =>
      req.url.startsWith('/v1/') ? r.handle(req, res) : serve(req, res),
    )
    const origin = provider.replace('127.0.0.1', 'localhost')
    for (const remote of [false, true]) {
      const profile = await tab(site)
      await profile.go(origin + '/')
      await profile.enroll('Drew', remote ? origin : '')
      await authenticator(profile)
      await profile.button('Account and settings')
      await profile.button('Remember this device')
      await profile.fill('currentPassword', phrase)
      await profile.button('Remember this device')
      await profile.has('Device remembered')
      await profile.closeModal()
      const client = await site.page({
        context: profile.context,
        path: requester + '/examples/browser.html',
      })
      await client.js('document.querySelector("#provider").value=' + JSON.stringify(origin))
      const popup = await request(site, client)
      await popup.wait('!!document.querySelector("[name=password]")')
      assert.equal(
        await popup.js('document.body.innerText.includes("Unlock with this device")'),
        !remote,
      )
      assert.equal(
        await popup.js('document.body.innerText.includes("quick unlock is off")'),
        remote,
      )
      await popup.js('document.querySelector("[name=password]").value=' + JSON.stringify(phrase))
      await popup.click('button[type=submit]')
      await popup.wait('document.querySelector("h1")?.innerText==="Share a proof?"')
      await popup.click('button.secondary')
      await client.wait('document.querySelector("#result").innerText.includes("No proof shared")')
      await profile.clean()
    }
  },
)

const club = new URL('club/server.js', example)
test(
  'a second website decides from its own signed history, even when the visitor has older links',
  { skip: !existsSync(club) },
  async (t) => {
    const { createClub } = await import(club)
    const { site, provider, instance } = await localTLS(t)
    const profile = await tab(site),
      garden = await tab(site)
    await profile.go(provider + '/')
    await profile.enroll('Alex')
    await garden.go(provider + '/')
    await garden.enroll('Gail')
    await connect(profile, garden)
    async function history() {
      await garden.button('Account and settings')
      await garden.button('Exchange updates')
      const update = await readTransferText(await garden.packet())
      await garden.closeModal()
      return update
    }
    let network = await history(),
      handler
    const origin = await instance((req, res) => handler(req, res))
    handler = createClub({
      origin,
      provider,
      policy: { root: network.sender, days: 90 },
      loadNetwork: () => network.net,
    })
    const visitor = await site.page({
      context: profile.context,
      path: origin + '/',
      width: 375,
      height: 775,
    })
    const ready = () =>
      visitor.wait(
        'document.querySelector("#request")?.textContent==="Check my connection" && !document.querySelector("#request").disabled',
      )
    async function approve() {
      await ready()
      const popup = await request(site, visitor)
      await popup.wait('!!document.querySelector("[name=password]")')
      assert.equal(await popup.js('document.querySelector(".proofOrigin").innerText'), origin)
      await popup.js('document.querySelector("[name=password]").value=' + JSON.stringify(phrase))
      await popup.click('button[type=submit]')
      await popup.wait('document.querySelector("h1")?.innerText==="Share a proof?"')
      await popup.click('button.primary')
    }
    await ready()
    assert.equal(await visitor.js('document.cookie'), '')
    assert.ok(await visitor.js('document.querySelector("#rule").textContent.includes("90 days")'))
    await visitor.snap('club')
    await approve()
    await visitor.wait('document.querySelector("#result").textContent.includes("greenhouse")')
    assert.equal(await visitor.js('document.body.innerText.includes("Alex")'), false)
    await visitor.click('#request')
    await ready()
    await garden.button('My network')
    await garden.click('.person button[title="Alex"]')
    await garden.button('Unlink or block')
    await garden.button('Block this person')
    network = await history()
    await approve()
    await visitor.wait('document.querySelector("#result").textContent.includes("enough paths")')
    assert.equal(await visitor.js('document.body.innerText.includes("greenhouse")'), false)
    await profile.clean()
    await garden.clean()
  },
)

test(
  'an organizer exports a matching file and deadline for a different HTTPS site without running a relay',
  { skip: !existsSync(club) },
  async (t) => {
    const { configuredClub } = await import(club)
    const { site, provider, instance } = await localTLS(t)
    const garden = await tab(site),
      member = await tab(site)
    for (const [p, name] of [
      [garden, 'Sage'],
      [member, 'Ash'],
    ]) {
      await p.go(provider + '/')
      await p.enroll(name)
    }
    await connect(garden, member)
    await site.call('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: site.profile,
      eventsEnabled: true,
      browserContextId: garden.context,
    })
    await garden.js('navigator.clipboard.writeText=async value=>{globalThis.copied=value}')
    await garden.size(375, 812)
    await garden.button('Account and settings')
    await garden.button('Exchange updates')
    await garden.button('Use in an app I run')
    await garden.has('whole public history', 'dialog')
    await garden.snap('operator')
    await garden.js(
      'const select=document.querySelector("dialog select"); select.value="15"; select.dispatchEvent(new Event("change"))',
    )
    const started = Date.now()
    await garden.button('Prepare network file')
    await garden.has('Use until', 'dialog')
    await garden.snap('operator-ready')
    const saving = site.events.length
    await garden.button('1 · Save network file')
    await garden.button('2 · Copy settings')
    const settings = await garden.js('globalThis.copied')
    const pin = JSON.parse(settings)
    assert.deepEqual(Object.keys(pin).sort(), ['root', 'tip', 'until'])
    assert.ok(pin.until >= started + 900000 && pin.until <= Date.now() + 900000)
    assert.equal(await garden.js('document.querySelector("[name=networkPin]").value'), settings)
    const download = await site.download(saving)
    assert.equal(download.suggestedFilename, '302-update.llap')
    const file = download.filePath ?? join(site.profile, download.suggestedFilename)
    const text = await readFile(file, 'utf8')
    assert.equal(JSON.parse(text).tip, pin.tip)
    assert.equal(JSON.parse(text).sender, pin.root)
    assert.ok(!text.includes(phrase))
    await garden.closeModal()
    let app
    const origin = await instance((req, res) => app(req, res))
    app = configuredClub({
      APP_ORIGIN: origin,
      LLAP_PIN: settings,
      LLAP_FILE: file,
      PROVIDER: provider,
    })
    const visitor = await site.page({
      context: member.context,
      path: origin + '/',
      width: 375,
      height: 800,
    })
    await visitor.wait('document.querySelector("#rule").innerText.includes("using a saved copy")')
    await visitor.snap('operator-garden')
    assert.equal(
      await visitor.js('document.body.innerText.includes(' + JSON.stringify(pin.root) + ')'),
      false,
    )
    const popup = await request(site, visitor)
    await popup.wait('!!document.querySelector("[name=password]")')
    await popup.js('document.querySelector("[name=password]").value=' + JSON.stringify(phrase))
    await popup.click('button[type=submit]')
    await popup.wait('document.querySelector("h1")?.innerText==="Share a proof?"')
    await popup.click('button.primary')
    await visitor.wait('document.querySelector("#result").innerText.includes("greenhouse")')
    await garden.clean()
    await member.clean()
  },
)

if (process.env.LLAP_CHECK)
  test('the standalone C verifier accepts a response copied from an original device', async (t) => {
    const site = await fixture(t)
    const a = await tab(site)
    await a.enroll('Jordan')
    await a.button('Account and settings')
    const id = await a.js('document.querySelector("dialog .selectable").textContent')
    await a.button('Verify for another app')
    const checker = spawn(process.env.LLAP_CHECK, ['https://garden.example'], { timeout: 15000 })
    const done = once(checker, 'close')
    const lines = createInterface({ input: checker.stdout, crlfDelay: Infinity })
    t.after(() => {
      lines.close()
      if (checker.exitCode === null) checker.kill()
    })
    const reader = lines[Symbol.asyncIterator]()
    const question = (await reader.next()).value
    const { v, origin, until, nonce } = JSON.parse(question)
    // A copy tool can reorder request fields. The returned proof is canonical.
    await a.fill('request', JSON.stringify({ v, origin, until, nonce }))
    await a.has('https://garden.example', 'dialog')
    await a.button('Create response')
    await a.wait('!!document.querySelector("[name=response]")')
    const proof = await a.js('document.querySelector("[name=response]").value')
    checker.stdin.end(proof + '\n')
    assert.equal((await reader.next()).value, 'Signature verified for ' + id)
    assert.equal((await done)[0], 0)
    await a.clean()
  })
