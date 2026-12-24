// SPDX-License-Identifier: AGPL-3.0-only

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { serve } from '../server.mjs'
import { example, names } from '../docs/app/demo.js'

test('a first visit explains reach without signing in or running scripts', async (t) => {
  const requests = []
  const site = await fixture(t, (req, res) => {
    requests.push(req.url)
    return serve(req, res)
  })
  for (const scripts of [true, false]) {
    const p = await site.page({ scripts, width: 1120, height: 940 })
    if (scripts) await p.wait('!!document.querySelector(".haveInvitation")')
    assert.equal(await p.js('!!document.querySelector("#begin").offsetWidth'), scripts)
    assert.equal(await p.js('!!document.querySelector("a.trySample").offsetWidth'), true)
    assert.match(await p.js('document.querySelector("main").innerText'), /in person/)
    const intro = await p.js('document.querySelector(".pitchCopy").innerText')
    assert.match(intro, /for people only/i)
    assert.match(intro, /rely on each other to keep bots out/i)
    assert.match(intro, /chat with friends/i)
    assert.match(intro, /your networks join/)
    assert.match(intro, /Only people in your network can message you/)
    assert.match(intro, /however long the chain/)
    assert.match(intro, /who connects you/)
    assert.match(intro, /no ads or infinite scroll/i)
    if (scripts) {
      assert.deepEqual(
        await p.js('[...document.querySelectorAll(".entry button")].map(b=>b.textContent.trim())'),
        ['Create a profile', 'I have a profile', 'I have a group invitation'],
      )
    }
    // Leave the instructions for meeting to the point of use, even in the FAQs.
    assert.doesNotMatch(
      await p.js('document.querySelector("main").textContent'),
      /scan|QR code|eight words|relay|both phones/i,
    )
    assert.equal(await p.js('document.images.length'), 0)
    if (!scripts) assert.match(await p.js('document.body.innerText'), /JavaScript/)
    await p.js('document.fonts.ready.then(()=>true)')
    await p.snap(scripts ? 'front' : 'front-reader')
    for (const width of [960, 800, 720, 575, 520, 430, 393, 375, 360, 320]) {
      await p.size(width, 844)
      assert.equal(
        await p.js('document.documentElement.scrollWidth'),
        await p.js('document.documentElement.clientWidth'),
        'overflow at ' + width,
      )
      if (scripts) {
        assert.ok(
          (await p.js(
            'document.querySelector(".haveInvitation").getBoundingClientRect().bottom',
          )) <= 720,
          'invite visible on the first screen at ' + width,
        )
        assert.equal(
          await p.js(
            '[...document.querySelectorAll(".entry button")].every(b=>b.getBoundingClientRect().height>=44)',
          ),
          true,
        )
        if ([320, 375, 430, 575].includes(width)) await p.snap('front-' + width)
      }
    }
    await p.click('summary')
    await p.wait('document.querySelector("details").open')
    const result = 'document.querySelector("#exampleResult").innerText'
    assert.match(await p.js(result), /either of them/)
    await p.click('.exampleChoice')
    await p.wait(result + '.includes("Neither")')
    assert.equal(
      await p.js('document.documentElement.scrollWidth'),
      await p.js('document.documentElement.clientWidth'),
    )
    await p.snap('reach-off')
    await p.click('.exampleChoice')
    await p.wait(result + '.includes("either of them")')
    await p.click('details:last-of-type summary')
    const limits = await p.js('document.querySelector("details:last-of-type").innerText')
    assert.match(limits, /Bot accounts aren’t allowed/)
    assert.match(limits, /hand an account to a bot/)
    assert.match(limits, /report or block/)
    await p.click('details:last-of-type a[href="guide.html#reports"]')
    await p.wait('location.hash==="#reports" && !!document.querySelector("#reports")')
    await p.close()
  }
  assert.equal(
    requests.some((url) => url.startsWith('/v1/')),
    false,
  )
  assert.deepEqual(site.errors, [])
})

test('the demo identifies practice content in both reading modes at every width', async (t) => {
  const requests = []
  const site = await fixture(t, (req, res) => {
    requests.push(req.url)
    return serve(req, res)
  })
  for (const scripts of [true, false]) {
    const p = await site.page({ scripts, path: '/mock/' })
    if (scripts) await p.wait('!!document.querySelector(".demoNotice")')
    else {
      const { net } = await example()
      const posts = [...net.events.values()].filter((e) => ['post', 'reply'].includes(e.body.type))
      const excerpt = await p.js(`Array.from(document.querySelectorAll('article'), article => [
        [article.querySelector('.author').textContent, article.querySelector('.postText').textContent],
        ...Array.from(article.querySelectorAll('details:first-of-type blockquote'), quote =>
          [quote.querySelector('b').textContent, quote.querySelector('p').textContent])
      ]).flat()`)
      assert.equal(new Set(names.map((name) => name[0])).size, names.length)
      assert.equal(excerpt.length, 14)
      for (const [name, text] of excerpt) {
        assert.ok(
          posts.some((e) => e.body.text === text && net.people.get(e.author).name === name),
          text,
        )
      }
    }
    for (const width of [1366, 992, 780, 512, 390, 320]) {
      await p.size(width, 780)
      const notice = await p.js(
        '(()=>{const d=document.querySelector(".demoNotice,main>.note");return [d.innerText,d.getBoundingClientRect().bottom]})()',
      )
      assert.match(notice[0], /fictional/i)
      assert.ok(
        notice[1] > 0 && notice[1] < 390,
        'disclosure visible before the first post at ' + width,
      )
      assert.equal(await p.js('document.images.length'), 0)
    }
    await p.close()
  }
  assert.equal(
    requests.some((url) => /\.jpe?g|hello\.svg|\/v1\//.test(url)),
    false,
  )
  assert.deepEqual(site.errors, [])
})
