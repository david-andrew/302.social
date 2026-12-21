// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:https'
import { X509Certificate, createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture } from './browser.mjs'
import { tab, phrase, connect } from './flows.mjs'
import { serve } from '../server.mjs'

const example = new URL('../../llap/examples/browser.html', import.meta.url)
const localTLS = async (t) => {
  // Temporary loopback certificate. Only this exact public key is accepted
  // by this isolated browser. No changes to the machine's trust settings.
  const dir = await mkdtemp(join(tmpdir(), '302-approval-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const certfile = join(dir, 'test.crt'),
    keyfile = join(dir, 'test.key')
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      keyfile,
      '-out',
      certfile,
    ],
    { stdio: 'ignore' },
  )
  const cert = await readFile(certfile),
    key = await readFile(keyfile)
  const spki = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })
  const pin = createHash('sha256').update(spki).digest('base64')
  async function instance(handle) {
    const s = createServer({ cert, key }, handle).listen(0, '127.0.0.1')
    await once(s, 'listening')
    t.after(() => {
      s.closeAllConnections()
      s.close()
    })
    return 'https://127.0.0.1:' + s.address().port
  }
  const provider = await instance(serve)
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
  return {
    provider,
    requester,
    site: await fixture(t, serve, ['--ignore-certificate-errors-spki-list=' + pin]),
  }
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
    await neighbor.button('Save update')
    const file = join(site.profile, '302-update.llap')
    for (let i = 0; i < 100 && !existsSync(file); i++) await delay(25)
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
    await unlock()
    await profile.button('Account and settings')
    await profile.button('Lock this device')
    await client.wait('document.querySelector("#result").innerText.includes("No proof shared")')
    await profile.has('Welcome back')
    await profile.clean()
  },
)
