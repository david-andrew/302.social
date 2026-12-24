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
  await p.wait('document.querySelector("main h1").innerText.includes("starts in person")')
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

test('the guide index and volunteer instructions can be reached directly on a small phone without scripts', async (t) => {
  const site = await fixture(t)
  const p = await site.page({ scripts: false, path: '/guide.html', width: 390, height: 844 })
  assert.equal(
    await p.js('document.querySelector("#unlockCheck button").getClientRects().length'),
    0,
  )
  assert.ok(await p.js('document.body.innerText.includes("Remember this device")'))
  assert.equal(await p.js('document.querySelector(".guideFind").checkVisibility()'), false)
  assert.equal(await p.js('document.querySelector(".guideBook").open'), false)
  assert.ok(await p.js('document.querySelector("main").innerText.split(/\\s+/).length < 70'))
  const fits = async () => {
    assert.equal(
      await p.js('document.documentElement.scrollWidth - document.documentElement.clientWidth'),
      0,
    )
  }
  await p.snap('manual-phone')
  await p.click('.guideStart a[href="#links"]')
  await p.wait(
    'location.hash==="#links" && document.querySelector(".guideBook").open && document.querySelector("#links h2").checkVisibility()',
  )
  await p.click('header a[href="#contents"]')
  await p.wait('document.querySelector(".guideIndex").open')
  await p.snap('manual-index')
  assert.deepEqual(
    await p.js(
      `[...document.querySelectorAll('main .prose[id],main .prose h3[id]')].filter(t=>!document.querySelector('#contents a[href="#'+t.id+'"]')).map(t=>t.id)`,
    ),
    [],
  )
  assert.deepEqual(
    await p.js(
      `[...document.querySelectorAll('a[href^="#"]')].filter(a=>!document.getElementById(a.hash.slice(1))).map(a=>a.hash)`,
    ),
    [],
  )
  await p.size(320, 720)
  await fits()
  await p.click('#contents a[href="#recovery"]')
  await p.wait(
    'location.hash==="#recovery" && document.querySelector("#recovery").getBoundingClientRect().top<240',
  )
  await p.snap('manual-recovery')
  await p.size(1160, 870)
  await p.click('header a[href="#contents"]')
  await p.wait('location.hash==="#contents"')
  await p.snap('manual-wide')
  await p.click('#contents a[href="#group"]')
  await p.wait('location.hash==="#group"')
  await p.click('#group a[href$="#volunteer"]')
  await p.wait(
    'document.readyState==="complete" && location.hash==="#volunteer" && document.querySelector("#ask")?.open',
  )
  // The fragment can open before the page fonts finish moving inline links.
  await p.js('document.fonts.ready.then(()=>true)')
  await p.click('a[href="#tryHosting"]')
  await p.wait('location.hash==="#tryHosting" && document.querySelector("#practice").open')
  await p.size(320, 720)
  await fits()
  await p.go('/source.html')
  await fits()
  await p.snap('source-phone')
  await p.click('.openApp')
  await p.wait('!!document.querySelector(".welcomeInfo")')
  assert.deepEqual(site.errors, [])
})

test('the guide finds tasks in ordinary words without sending or saving the search', async (t) => {
  const requests = []
  const site = await fixture(t, (req, res) => {
    requests.push(req.url)
    return serve(req, res)
  })
  const p = await site.page({ path: '/guide.html', width: 320, height: 700 })
  await p.wait('document.querySelector(".guideFind input")?.checkVisibility()')
  await p.js('document.fonts.ready.then(()=>true)')
  await p.snap('help-start')
  const find = (query) =>
    p.js(`(() => {
    const input = document.querySelector('.guideFind input')
    input.value = ${JSON.stringify(query)}
    input.dispatchEvent(new Event('input', {bubbles:true}))
    return [...document.querySelectorAll('.guideFind nav a')].map(a=>a.hash)
  })()`)
  const before = requests.length
  for (const [query, target] of [
    ['add phone', '#devices'],
    ['cat photos', '#pets'],
    ['private photo', '#chat-media'],
    ['sign up', '#create'],
    ['where is my test query', null],
    ['forgot password', '#recovery'],
    ['live sharing', '#live'],
    ['fingerprint', '#unlock'],
  ]) {
    const results = await find(query)
    assert.equal(results[0] || null, target)
    assert.equal(await p.js('document.querySelector(".guideStart").checkVisibility()'), !target)
  }
  assert.equal(requests.length, before)
  assert.equal(await p.js('location.search || location.hash'), '')
  assert.equal(await p.js('sessionStorage.length + localStorage.length'), 0)
  await p.snap('help-results')
  await p.click('.guideFind nav a[href="#unlock"]')
  await p.wait('location.hash === "#unlock" && document.querySelector("#unlock").checkVisibility()')
  await p.wait('document.querySelector("#unlock").getBoundingClientRect().top < 200')
  await p.go('/guide.html#device-sync')
  await p.wait('document.querySelector("#device-sync").checkVisibility()')
  assert.deepEqual(site.errors, [])
})
