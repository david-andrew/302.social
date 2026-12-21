// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { serve } from '../server.mjs'

test('read the feed, expand a reply and navigate the guide with scripting disabled', async (t) => {
  const requests = []
  const site = await fixture(t, (req, res) => {
    requests.push(req.url)
    return serve(req, res)
  })
  const p = await site.page({ scripts: false })
  await p.wait('document.querySelector("main").innerText.includes("you build in person")')
  await p.click('a.trySample')
  await p.wait('document.querySelectorAll("article").length===4')
  await p.wait('document.readyState==="complete"')
  await p.snap('reader')
  await p.click('summary')
  await p.wait('document.querySelector("details").open')
  assert.match(
    await p.js('document.querySelector("blockquote blockquote").innerText'),
    /picnic area/,
  )
  await p.click('#spanish summary')
  await p.wait(
    'document.querySelector("#spanish").open && document.querySelectorAll("#spanish [lang=es]").length===2',
  )
  await p.click('#arguments summary')
  await p.wait(
    'document.querySelector("#arguments").open && document.querySelector("#arguments").innerText.includes("Challenge")',
  )
  for (const width of [1024, 768, 390, 320]) {
    await p.size(width, 844)
    assert.equal(
      await p.js('document.documentElement.scrollWidth'),
      await p.js('document.documentElement.clientWidth'),
    )
    if (width === 390) await p.snap('reader-mobile')
  }
  await p.click('a[href="guide.html#safety"]')
  await p.wait('location.hash==="#safety" && document.querySelector("#safety")')
  await p.wait('document.readyState==="complete"')
  await p.js('document.fonts.ready.then(()=>true)')
  await p.snap('guide-narrow')
  assert.equal(
    await p.js('document.querySelector(\'#about a[href="https://xkcd.com/3338/"]\').innerText'),
    'Internet Friends (xkcd #3338)',
  )
  assert.equal(
    await p.js('document.documentElement.scrollWidth'),
    await p.js('document.documentElement.clientWidth'),
  )
  assert.equal(
    requests.some((url) => url.startsWith('/v1/')),
    false,
  )
  assert.deepEqual(site.errors, [])
})
