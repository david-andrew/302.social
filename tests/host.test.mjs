// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once, EventEmitter } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer, request } from 'node:http'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { localTLS } from './tls.mjs'
import { tab } from './flows.mjs'
import { create, confirm, getInvite, phone } from './invited.mjs'
import { fingerprint, displayWords, wordList } from '../docs/protocol/words.js'
import { decode } from '../docs/protocol/events.js'

const cli = fileURLToPath(new URL('../../llap/examples/host.mjs', import.meta.url))
const options = { skip: !existsSync(cli) || !process.getuid, timeout: 65000 }
async function available() {
  const s = createServer().listen(0, '127.0.0.1')
  await once(s, 'listening')
  const port = s.address().port
  await new Promise((resolve) => s.close(resolve))
  return port
}
async function setup(t) {
  const { site: browser, provider, instance, certfile } = await localTLS(t)
  const site = {
    ...browser,
    url: provider,
    page: async (options) => {
      const raw = await browser.page(options)
      return { ...raw, go: (path = '/') => raw.go(new URL(path, provider).href) }
    },
  }
  const port = await available()
  const group = join(site.profile, 'group-data')
  const backup = join(site.profile, 'group-copy')
  const recovered = join(site.profile, 'restored')
  const requests = []
  const traffic = new EventEmitter()
  const base = await instance((req, res) => {
    requests.push(req.method + ' ' + req.url)
    if (req.url === '/v1/updates' && req.method === 'GET') traffic.emit('stream')
    const upstream = request(
      { host: '127.0.0.1', port, method: req.method, path: req.url, headers: req.headers },
      (response) => {
        res.writeHead(response.statusCode, response.headers)
        response.pipe(res)
      },
    )
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(503)
      res.end()
    })
    res.on('close', () => upstream.destroy())
    req.pipe(upstream)
  })
  const children = new Set()
  t.after(async () => {
    for (const p of children) {
      const ended = once(p, 'exit')
      p.kill('SIGTERM')
      await ended
    }
  })
  async function command(home, action, value, reply, expectUnreachable = false) {
    const p = spawn(process.execPath, [cli, action, ...(value ? [value] : [])], {
      env: {
        LLAP_HOME: home,
        PORT: String(port),
        APP_ORIGIN: provider,
        TMPDIR: site.profile,
        NODE_EXTRA_CA_CERTS: certfile,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    children.add(p)
    let output = '',
      pending = ''
    const ready = Promise.withResolvers()
    const consume = (chunk) => {
      output += chunk
      pending += chunk
      if (action === 'start') {
        if (output.includes('the private link') || output.includes('organizer has joined'))
          ready.resolve()
        if (output.includes('No new link')) {
          if (expectUnreachable) ready.resolve()
          else ready.reject(Error('Startup address check failed.'))
        }
      }
      if (reply && pending.endsWith(' ')) {
        const answer = reply(pending)
        if (answer !== undefined) {
          pending = ''
          p.stdin.write(answer + '\n')
        }
      }
    }
    const closed = once(p, 'close')
    p.stdout.setEncoding('utf8').on('data', consume)
    p.stderr.setEncoding('utf8').on('data', consume)
    closed.then(([code]) => {
      children.delete(p)
      if (code === 0 && action !== 'start') ready.resolve()
      else
        ready.reject(
          Error(
            'Host process ended before setup completed. ' +
              output.replace(/llap:join:\S+/g, '[invitation]'),
          ),
        )
    })
    await ready.promise
    return {
      output: () => output,
      stop: async () => {
        p.kill('SIGTERM')
        assert.deepEqual(await closed, [0, null])
      },
    }
  }
  return { site, group, backup, recovered, base, command, requests, traffic }
}
async function comparison(p) {
  await p.button('Account and settings')
  await p.button('Service status')
  await p.button('Compare saved history')
  await p.has('signed changes', 'dialog')
  await p.wait('document.querySelectorAll("dialog .wordList ol li b").length===8')
  return p.js(
    '[...document.querySelectorAll("dialog .wordList ol li b")].map(n=>n.textContent).join(" ")',
  )
}

test(
  'one volunteer starts a checked HTTPS service, compares the backup with two devices and restores a working conversation',
  options,
  async (t) => {
    const { site, base, group, backup, recovered, command, requests, traffic } = await setup(t)
    const typo = 'https://127.0.0.1:' + (await available())
    const failed = await command(group, 'start', typo, null, true)
    assert.equal(existsSync(join(group, 'start.txt')), false)
    await failed.stop()
    const app = await command(group, 'start', base)
    const link = readFileSync(join(group, 'start.txt'), 'utf8').trim()
    assert.ok(!app.output().includes('llap:join:'))
    assert.ok(link.startsWith(site.url + '/#llap:join:1:'))
    assert.deepEqual(requests.slice(0, 4), [
      'GET /v1/events',
      'OPTIONS /v1/updates',
      'OPTIONS /v1/events',
      'POST /v1/access/challenge',
    ])
    await command(group, 'check')
    const phoneCheck = await site.page({ path: site.url + '/host.html', width: 390 })
    await phoneCheck.js(
      'document.getElementById("address").value=' +
        JSON.stringify(base) +
        ';document.getElementById("address").dispatchEvent(new Event("input"))',
    )
    await phoneCheck.click('#probe')
    await phoneCheck.wait(
      'document.querySelector("#result").innerText.includes("reached an invitation service")',
    )
    await phoneCheck.close()
    const a = await tab(site, phone),
      b = await tab(site, phone)
    await create(a, link, 'Kai')
    await confirm(a)
    await create(b, await getInvite(a), 'Jay')
    await confirm(b)
    for (const p of [a, b]) {
      await p.button('Messages')
      await p.button('Link up')
    }
    await a.js('document.querySelector(".myCodeLookup").open=true')
    await b.wait('!!document.querySelector(".myCode code")?.textContent')
    await a.fill('code', await b.js('document.querySelector(".myCode code").textContent'))
    await a.button('Check')
    await a.button('We’re together · Confirm')
    await b.button('Review')
    await b.button('We’re together · Confirm')
    for (const p of [a, b]) {
      await p.has('You’re linked!')
      await p.closeModal()
    }
    await a.button('Message')
    await a.fill('text', 'A message before moving')
    await a.button('Send message')
    await a.has('A message before moving', '.bubbles')
    await a.closeModal()
    await b.wait('document.querySelector("nav [data-unread]")?.dataset.unread==="1"')
    const latest = await comparison(a)
    assert.equal(await comparison(b), latest)
    await b.snap('history-words')
    await command(group, 'backup', backup)
    await command(group, 'verify', backup)
    await app.stop()
    await assert.rejects(command(group, 'start', typo), /original address/)
    for (const p of [a, b]) await p.has('Try again', 'main')
    await command(recovered, 'restore', backup)
    const { tip } = JSON.parse(readFileSync(join(recovered, 'review.json'), 'utf8'))
    const words = wordList(
      readFileSync(new URL('../docs/words/english.txt', import.meta.url), 'utf8'),
    )
    assert.equal(latest, displayWords(fingerprint(decode(tip)), words).join(' '))
    const db = new DatabaseSync(join(recovered, 'history.sqlite'), { readOnly: true })
    assert.equal(db.prepare('SELECT count(*) n FROM admissions WHERE active=1').get().n, 0)
    db.close()
    await command(recovered, 'resume', null, (q) => {
      if (q.includes('History check >')) return latest
      if (q.endsWith('[yes/no] ') || q.endsWith('yes, no or stop. ')) return 'yes'
    })
    const next = await command(recovered, 'start')
    assert.equal(existsSync(join(recovered, 'start.txt')), false)
    for (const p of [a, b]) {
      await p.closeModal()
      await p.wait('!document.querySelector("main")?.innerText.includes("Try again")', 18000)
    }
    await b.button('Message Kai')
    await b.has('A message before moving', '.bubbles')
    await b.fill('text', 'Back together')
    const awake = once(traffic, 'stream', { signal: AbortSignal.timeout(5000) })
    await b.js("window.dispatchEvent(new Event('online'))")
    await awake
    assert.equal(await b.js('document.querySelector("dialog [name=text]").value'), 'Back together')
    await b.button('Send message')
    await b.has('Back together', '.bubbles')
    await a.button('Message Jay')
    await a.has('Back together', '.bubbles')
    assert.ok(!requests.some((x) => x.includes('llap:join:')))
    assert.ok(!next.output().includes('llap:join:'))
    await a.close()
    await b.close()
    await next.stop()
  },
)
