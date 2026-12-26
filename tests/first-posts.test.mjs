// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { tab, phrase, connect, connectRelay } from './flows.mjs'
import { phone, options, setup, confirm, create, getInvite } from './invited.mjs'
import { choosePhoto } from './chat-media.mjs'

async function invite(p, url) {
  await p.js('location.hash=' + JSON.stringify(new URL(url).hash))
  await p.wait('!location.hash && document.querySelector("dialog[open]")')
}
async function post(p, text, photo = false) {
  await p.button('Write a post')
  await p.fill('text', text)
  if (photo) {
    await p.button('Add a topic')
    await p.fill('topic', 'Outdoors')
    await p.button('Add a place')
    await p.fill('place', 'Canal')
    await choosePhoto(p)
    await p.wait('document.querySelector("dialog img.preview")?.naturalWidth>0')
    await p.fill('alt', 'The view from the path')
  }
  await p.button('Post publicly')
  await p.has(text, 'main')
  await p.wait('!document.querySelector("dialog[open]")')
}
async function reopen(p, site) {
  const next = await tab(site, { ...phone, context: p.context })
  await next.fill('password', phrase)
  await next.button('Unlock')
  await next.ready()
  return next
}

test('an invitation from the post editor keeps the unfinished text private', options, async (t) => {
  const { site, url, traffic, r } = await setup(t)
  const p = await tab(site, phone)
  await p.enroll('Pat')
  await p.button('Write a post')
  await p.fill('text', 'Private draft before joining')
  await p.button('use a group invitation')
  await p.fill('privateLink', url)
  await p.button('Review invitation')
  await p.has('Join this group?', 'dialog')
  assert.doesNotMatch(await p.js('document.querySelector("dialog").innerText'), /Private draft/)
  assert.deepEqual(traffic, [])
  await confirm(p, false)
  assert.equal(r.net.events.size, 1)
  await p.button('Saved')
  await p.button('Drafts')
  await p.has('Private draft before joining', 'dialog')
  await p.clean()
})

test(
  'a late invitation previews all earlier names and posts, shares only on approval and leaves drafts private',
  options,
  async (t) => {
    const { site, url: first, traffic, r } = await setup(t)
    let host = await tab(site, phone)
    await create(host, first, 'Robin')
    await confirm(host)
    await post(host, 'Tomorrow at the library')
    const url = await getInvite(host)
    await host.close()
    const before = traffic.length
    const p = await tab(site, phone)
    await p.enroll('Earlier name')
    await p.button('Account and settings')
    await p.button('Edit profile')
    await p.fill('name', 'Current name')
    await p.fill('bio', 'Bring a camera')
    await p.button('Save profile')
    await p.has('Profile updated.')
    await p.closeModal()
    await post(p, 'Along the towpath', true)
    await post(p, 'Second public note')
    await post(p, 'Third public note')
    await p.button('Write a post')
    await p.fill('text', 'Never published')
    await p.click('dialog .writingActions summary')
    await p.button('Save draft')
    await p.wait('!document.querySelector("dialog[open]")')
    await p.button('Account and settings')
    await p.button('I have a group invitation')
    await p.fill('privateLink', url)
    await p.button('Review invitation')
    for (const text of [
      'Earlier name',
      'Current name',
      'Bring a camera',
      'Along the towpath',
      'The view from the path',
      'The group gets this preview',
      'Outdoors',
      'Canal',
      'Second public note',
    ])
      await p.has(text, '.signupList')
    await p.wait('document.querySelector(".signupList img")?.naturalWidth>0')
    assert.ok(
      await p.js(
        '!document.querySelector("dialog [name=agree]") && !document.querySelector("dialog").innerText.includes("Never published")',
      ),
    )
    await p.size(320, 715)
    assert.ok(
      await p.js(
        'document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth',
      ),
    )
    await p.snap('signup-first-posts')
    await p.button('Review next entries')
    await p.has('Third public note', '.signupList')
    await p.button('Previous entries')
    await p.has('Earlier name', '.signupList')
    await p.button('Continue without joining')
    await p.wait('!document.querySelector("dialog[open]")')
    await invite(p, url)
    await p.button('Review next entries')
    await p.click('[name=agree]')
    await p.button('Join this group')
    assert.deepEqual(traffic.slice(before), [])
    await p.click('[name=shareEarlier]')
    await p.button('Join this group')
    await p.wait('!document.querySelector("dialog[open]")')
    assert.equal(r.net.events.size, 8)
    const posted = [...r.net.events.values()].find((e) => e.body.text === 'Along the towpath')
    assert.ok(posted.body.image.length <= 32000)
    assert.equal(r.net.events.get(posted.prev).body.namespace, 'social.302.photo.v1')
    assert.deepEqual(
      [...r.net.people.values()].map((p) => p.name),
      ['Robin', 'Current name'],
    )
    assert.ok(!JSON.stringify([...r.net.events.values()]).includes('Never published'))
    await p.button('Drafts')
    await p.has('Never published', 'dialog')
    await p.closeModal()
    host = await reopen(host, site)
    assert.ok(
      !(await host.js('document.querySelector("main").innerText.includes("Along the towpath")')),
    )
    await connectRelay(p, host, r)
    // Neither reader should lose their place when the link brings in posts.
    await host.has('3 new', '.catchUp')
    await p.has('1 new', '.catchUp')
    await host.button('Show new posts')
    await p.button('Show new posts')
    await host.has('Along the towpath', 'main')
    await p.has('Tomorrow at the library', 'main')
    await host.clean()
    await p.clean()
  },
)

test(
  'an interrupted join resumes after restart without sending accepted entries again',
  options,
  async (t) => {
    const shared = await setup(t)
    const { site, url, traffic } = shared
    const p = await tab(site, phone)
    await p.enroll('River')
    await post(p, 'First public note')
    await post(p, 'Another public note')
    await invite(p, url)
    await p.js(`(()=>{
    const send = window.fetch
    let writes = 0
    window.fetch = async function (url, init) {
      const response = await send(url, init)
      if (new URL(url).pathname === '/v1/events' && init?.method==='POST' && ++writes===2) {
        await response.text()
        throw new TypeError('Failed to fetch')
      }
      return response
    }
  })()`)
    await p.click('[name=shareEarlier]')
    await p.click('[name=agree]')
    await p.button('Join this group')
    await p.has('received some entries already', 'dialog')
    assert.equal(shared.r.net.events.size, 2)
    await p.close()
    await shared.restart()
    const before = traffic.length
    const back = await reopen(p, site)
    await back.button('Review signup')
    await back.has('Another public note', '.signupList')
    assert.equal(traffic.length, before)
    await back.click('[name=shareEarlier]')
    await back.click('[name=agree]')
    await back.button('Finish signup')
    await back.wait('!document.querySelector("dialog[open]")')
    assert.equal(shared.r.net.events.size, 3)
    assert.equal(traffic.filter((t) => t.path === '/v1/events' && t.method === 'POST').length, 3)
    await back.clean()
  },
)

test(
  'posting in a second tab clears approval before the invitation can be used',
  options,
  async (t) => {
    const { site, url, traffic, r } = await setup(t)
    const p = await tab(site, phone)
    await p.enroll('Rowan')
    const next = await reopen(p, site)
    await invite(p, url)
    await p.click('[name=agree]')
    await post(next, 'A later post from another tab')
    await p.has('A later post from another tab', '.signupList')
    await p.has('Your profile changed while you were here', 'dialog')
    assert.ok(
      await p.js(
        '!document.querySelector("dialog [name=agree]").checked && !document.querySelector("dialog [name=shareEarlier]").checked',
      ),
    )
    await p.button('Join this group')
    await p.button('Continue without joining')
    assert.deepEqual(traffic, [])
    assert.equal(r.net.events.size, 0)
    await next.close()
    await invite(p, url)
    await p.click('[name=shareEarlier]')
    await confirm(p, false)
    assert.equal(r.net.events.size, 2)
    await p.clean()
  },
)

test('an invitation never transfers a hidden post or an existing network', options, async (t) => {
  const { site, url, traffic, r } = await setup(t)
  const a = await tab(site, phone)
  await a.enroll('Sky')
  await post(a, 'An old post I hid')
  await a.button('Post options')
  await a.button('Hide this in the app')
  await a.wait('!document.querySelector("dialog[open]")')
  const blocked = async (p) => {
    await invite(p, url)
    await p.has('Keep this profile', 'dialog')
    assert.ok(
      await p.js(
        '!document.querySelector("dialog [name=agree],dialog [name=shareEarlier],dialog .signupList")',
      ),
    )
    await p.button('Done')
    await p.wait('!document.querySelector("dialog[open]")')
  }
  await blocked(a)
  const b = await tab(site),
    c = await tab(site)
  await b.enroll('Alder')
  await c.enroll('Birch')
  await connect(b, c)
  await blocked(b)
  assert.deepEqual(traffic, [])
  assert.equal(r.net.events.size, 0)
  await a.clean()
  await b.clean()
  await c.clean()
})
