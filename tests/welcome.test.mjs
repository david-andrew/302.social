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

test('the drawing behind the introduction stays out of the way', async (t) => {
  const site = await fixture(t)
  const p = await site.page()
  await p.wait('!!document.querySelector(".haveInvitation")')
  await p.js('document.fonts.ready.then(()=>true)')
  const running = 'document.getAnimations().filter(a=>a.animationName).length'
  for (const width of [320, 360, 390, 570, 575, 800, 1099, 1100, 1280, 1440, 1600]) {
    await p.size(width, 844)
    assert.ok((await p.js(running)) > 0, 'drawing moves at ' + width)
    // At rest, together, coming apart and joined.
    for (const second of [0, 8, 11, 22, 25, 35, 50]) {
      const found = await p.js(`(() => {
        for (const a of document.getAnimations()) { a.pause(); a.currentTime = ${second * 1000} }
        scrollTo(0, 0)
        const buttons = [...document.querySelectorAll('.entry button')]
        const box = (el) => el.getBoundingClientRect()
        const covers = (a, b) =>
          a.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          covered: buttons.filter((b) =>
            [...document.querySelectorAll('.folk use, .folk text, .strip')].some((el) =>
              covers(box(el), box(b)))).length,
          blocked: buttons.filter((b) => {
            const r = box(b)
            return [.02, .5, .98].some((x) => [.05, .5, .95].some((y) =>
              document.elementFromPoint(r.x + r.width * x, r.y + r.height * y)?.closest('button') !== b))
          }).length,
          shown: [...document.querySelectorAll('.folk use')].filter((el) => {
            const r = box(el)
            return r.width && r.left >= 0 && r.right <= innerWidth
          }).length,
        }
      })()`)
      const where = ` at ${width}px, second ${second}`
      assert.equal(found.overflow, 0, 'overflow' + where)
      assert.equal(found.covered, 0, 'a figure over an entry button' + where)
      assert.equal(found.blocked, 0, 'an entry button that cannot be pressed' + where)
      assert.ok(found.shown >= 5, 'figures in view' + where)
    }
  }
  assert.equal(
    await p.js(
      `[...document.querySelectorAll('.web, .strip')].every(el => el.ariaHidden === 'true' &&
        !el.querySelector('a, button, input, [tabindex]'))`,
    ),
    true,
  )
  // Links stay attached to the people who walk: the two ends move by the same amount.
  const gap = await p.js(`(() => {
    const end = (path) => {
      const p = path.getPointAtLength(path.getTotalLength()), m = path.getScreenCTM()
      return new DOMPoint(p.x, p.y).matrixTransform(m)
    }
    const at = (second) => {
      for (const a of document.getAnimations()) a.currentTime = second * 1000
      return [...document.querySelectorAll('.near :is(path.met, path.via)[style]')].map(end)
    }
    const people = [...document.querySelectorAll('.near .folk [style] use')]
    const centre = (el) => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }
    const start = at(0), from = people.map(centre)
    let worst = 0
    for (const second of [5, 5.6, 6.4, 8, 10.5, 11.5, 18.6, 21, 25, 31.6, 34, 37]) {
      const now = at(second), to = people.map(centre)
      const walks = to.map(([x, y], i) => [x - from[i][0], y - from[i][1]])
      now.forEach((p, i) => {
        const dx = p.x - start[i].x, dy = p.y - start[i].y
        if (Math.hypot(dx, dy) < .5) return
        worst = Math.max(worst, Math.min(...walks.map(([x, y]) => Math.hypot(x - dx, y - dy))))
      })
    }
    return worst
  })()`)
  assert.ok(gap < 3, 'links drift from their people by ' + gap)
  await p.click('.still input')
  assert.equal(
    await p.js('getComputedStyle(document.querySelector(".near .m1")).animationPlayState'),
    'paused',
  )
  await p.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  assert.equal(await p.js(running), 0)
  assert.equal(await p.js('document.querySelector(".still").offsetWidth'), 0)
  await p.close()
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
