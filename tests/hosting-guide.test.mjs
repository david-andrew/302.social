// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { localTLS } from './tls.mjs'
import { serve } from '../server.mjs'

async function fits(p, width) {
  await p.size(width, 850)
  assert.equal(
    await p.js('document.documentElement.scrollWidth'),
    await p.js('document.documentElement.clientWidth'),
  )
}
test('a volunteer can pick a path, start, back up and read about a move with scripting disabled', async (t) => {
  const requests = []
  const site = await fixture(t, (req, res) => {
    requests.push(req.url)
    return serve(req, res)
  })
  const p = await site.page({ scripts: false, path: '/guide.html#group', width: 320 })
  await p.click('#group details > summary')
  await p.click('#group a[href="host.html"]')
  await p.wait('!!document.querySelector("#choose") && document.readyState==="complete"')
  assert.equal(await p.js('document.querySelector("#builder").hidden'), true)
  for (const section of ['ask', 'practice', 'home', 'domain', 'backup']) {
    await p.click('#' + section + ' summary')
    await p.wait('document.getElementById("' + section + '").open')
    await fits(p, 320)
  }
  assert.match(await p.js('document.querySelector("#backup").innerText'), /host.mjs verify/)
  assert.equal(
    requests.some((x) => x.startsWith('/v1/')),
    false,
  )
  assert.deepEqual(site.errors, [])
})

test('help a volunteer copy only safe addresses and ask before a private, bounded phone check', async (t) => {
  const { site, provider, instance } = await localTLS(t)
  const traffic = []
  let mode = 'ok'
  const base = await instance((req, res) => {
    traffic.push([req.method, req.url])
    assert.ok(!req.headers.authorization && !req.headers.cookie && !req.headers.referer)
    res.setHeader('Access-Control-Allow-Origin', provider)
    res.setHeader('Access-Control-Allow-Headers', 'content-type')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    if (req.method === 'OPTIONS') return res.writeHead(204).end()
    if (req.url === '/v1/events') return res.writeHead(mode === 'open' ? 200 : 401).end()
    assert.equal(req.url, '/v1/access/challenge')
    let data = ''
    req.on('data', (c) => {
      data += c
    })
    req.on('end', () => {
      assert.equal(data, '{}')
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          origin: mode === 'wrong' ? provider : base,
          nonce: 'A'.repeat(43),
          until: Date.now() + 45000,
        }),
      )
    })
  })
  const p = await site.page({ path: provider + '/host.html', width: 1120, height: 920 })
  await p.wait('!document.getElementById("builder").hidden')
  await p.snap('host-desktop')
  for (const width of [768, 620, 390, 320]) {
    await fits(p, width)
    if (width === 390) await p.snap('host-mobile')
  }
  const type = (x) =>
    p.js(
      '(()=>{const a=document.querySelector("#address");a.value=' +
        JSON.stringify(x) +
        ';a.dispatchEvent(new InputEvent("input",{inputType:"insertFromPaste"}))})()',
    )
  const command = () => p.js('document.querySelector("#runCommand").textContent')
  const initial = 'node examples/host.mjs start'
  for (const bad of [
    'http://host.invalid',
    base + '/more',
    'https://host.invalid;exit',
    'https://host.invalid:123456',
    'https://host.invalid:0',
    'https://302.social',
    'https://group.example.org',
    'https://name@host.invalid',
    'https://host.invalid/#llap:join:1:PRIVATE',
    base + '?ignored',
  ]) {
    await type(bad)
    assert.equal(await command(), initial)
    assert.equal(await p.js('document.querySelector("#tryAddress").hidden'), true)
    assert.ok(await p.js('!!document.querySelector("#problem").textContent'))
    if (/[?#@]/.test(bad)) assert.equal(await p.js('document.querySelector("#address").value'), '')
  }
  await type('https://Group.my-group.example/')
  assert.equal(await command(), initial + ' https://group.my-group.example')
  await p.js(
    'window.copied=[];Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied.push(t)}})',
  )
  await p.click('button[title="Copy start command"]')
  assert.deepEqual(await p.js('window.copied'), [initial + ' https://group.my-group.example'])
  await type(base)
  assert.deepEqual(traffic, [])
  await p.click('#probe')
  await p.wait(
    'document.querySelector("#result").innerText.includes("reached an invitation service")',
  )
  assert.deepEqual(traffic, [
    ['GET', '/v1/events'],
    ['OPTIONS', '/v1/access/challenge'],
    ['POST', '/v1/access/challenge'],
  ])
  await fits(p, 320)
  await p.snap('host-check')
  mode = 'wrong'
  await p.click('#probe')
  await p.wait('document.querySelector("#result").innerText.includes("clocks")')
  mode = 'open'
  await p.click('#probe')
  await p.wait('document.querySelector("#result").innerText.includes("sign-in")')
  await type('https://another.example')
  assert.equal(await p.js('document.querySelector("#result").textContent'), '')
  // The two protected test routes explicitly require sign-in. Chromium
  // may also print their expected HTTP response in the console.
  assert.ok(site.errors.length <= 2)
  assert.deepEqual(
    site.errors.filter((e) => !e.endsWith('401 (Unauthorized)')),
    [],
  )
})
