// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { access, copyFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { copyDemo } from '../scripts/copy-mock.mjs'
import { fixture } from './browser.mjs'
import { tab } from './flows.mjs'

test('a standalone demo has its own working links and never opens a personal profile', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), '302-demo-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const root = pathToFileURL(folder + '/')
  const docs = new URL('docs/', root)
  await copyDemo(docs)
  assert.equal((await readFile(new URL('CNAME', docs), 'utf8')).trim(), 'mock.302.social')
  await assert.rejects(access(new URL('sw.js', docs)), { code: 'ENOENT' })
  const server = new URL('server.mjs', root)
  await copyFile(new URL('../server.mjs', import.meta.url), server)
  const { serve } = await import(server)
  const requests = []
  const site = await fixture(t, (req, res) => {
    requests.push(req.url)
    return serve(req, res)
  })
  const p = await tab(site, { width: 375, height: 812 })
  await p.ready()
  assert.match(await p.js('document.querySelector(".demoNotice").innerText'), /fictional/i)
  assert.equal(await p.js('document.documentElement.dataset.home'), 'https://302.social/')
  assert.equal(await p.js('document.baseURI'), site.url + '/')
  await p.button('Messages')
  await p.has('Messages', 'main h1')
  assert.deepEqual(await p.js('indexedDB.databases().then(dbs=>dbs.map(db=>db.name))'), [])
  assert.equal(await p.js('localStorage.length'), 0)
  assert.equal(await p.js('navigator.serviceWorker.getRegistrations().then(list=>list.length)'), 0)
  await p.close()
  const reader = await site.page({ scripts: false, path: '/#read', width: 375, height: 812 })
  await reader.wait('document.querySelectorAll("article").length===4')
  await reader.snap('standalone-reader')
  const links = new Set()
  for (const path of ['/#read', '/guide.html', '/host.html', '/source.html']) {
    if (path !== '/#read') await reader.go(path)
    const hrefs = await reader.js('[...document.links].map(a=>a.href)')
    for (const href of hrefs) {
      const url = new URL(href)
      if (url.origin === site.url) links.add(url.pathname)
    }
    if (path === '/guide.html') {
      assert.equal(
        await reader.js('document.querySelector(".openApp").href'),
        'https://302.social/',
      )
      assert.ok(
        hrefs.includes('https://github.com/david-andrew/302.social/blob/main/docs/design.md'),
      )
    }
    if (path === '/source.html') {
      assert.ok(hrefs.includes('https://github.com/david-andrew/mock.302.social'))
      assert.ok(hrefs.includes('https://github.com/david-andrew/302.social/tree/main/sync'))
    }
  }
  assert.ok(links.has('/guide.html'))
  for (const path of links) await access(new URL('.' + path, docs))
  assert.ok(!requests.some((path) => path.startsWith('/v1/')))
  assert.deepEqual(site.errors, [])
})
