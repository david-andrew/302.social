// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { tab, phrase } from './flows.mjs'
import { phone, options, setup, open, confirm } from './invited.mjs'

async function paste(p, value) {
  await p.fill('privateLink', value)
  await p.button('Review invitation')
}
test(
  'move a one-use link from a chat browser to an installed app with no service contact before consent',
  options,
  async (t) => {
    const { site, url, traffic, r, base } = await setup(t)
    const chat = await tab(site, phone)
    await open(chat, url)
    await chat.snap('carry-intro')
    await chat.click('.carryInvitation summary')
    await chat.js(
      'Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.copied=text}}});true',
    )
    await chat.button('Copy invitation')
    await chat.wait('!!window.copied')
    assert.equal(await chat.js('window.copied'), url)
    await chat.snap('carry-steps')
    await chat.js('Object.defineProperty(navigator,"clipboard",{value:undefined});true')
    await chat.button('Copy invitation')
    await chat.wait('document.activeElement.name==="transferInvite"')
    assert.equal(await chat.js('document.activeElement.value'), url)
    await chat.button('Dismiss invitation')
    assert.ok(!(await chat.js('document.querySelector("[name=transferInvite]")')))
    await chat.close()
    const app = await tab(site, phone)
    await app.has('I have a group invitation')
    await app.snap('carry-home')
    await app.button('I have a group invitation')
    await app.snap('carry-open')
    for (const wrong of [
      url.replace(site.url, 'https://elsewhere.invalid'),
      url.replace('/#', '/other/#'),
      url.replace('#', '?test#'),
      'https://example.invalid',
      'llap:join:1:broken',
    ]) {
      await paste(app, wrong)
      await app.wait('!document.querySelector("dialog[open] [role=alert]").hidden')
      assert.equal(await app.js('document.querySelector("[name=privateLink]").value'), '')
      assert.equal(await app.js('location.hash'), '')
    }
    await paste(app, url.replace(/:[0-9]+$/, ':1'))
    await app.has('invitation expired', 'dialog[open]')
    await paste(app, ' ' + url + '\n')
    await app.has('Group invitation')
    await app.has(base)
    assert.equal(await app.js('location.hash'), '')
    await app.button('Create a profile')
    await app.fill('name', 'Taylor')
    await app.fill('password', phrase)
    await app.click('[name=consent]')
    await app.button('Create profile')
    await app.has('Join this group?', 'dialog')
    assert.deepEqual(traffic, [])
    assert.equal(r.net.events.size, 0)
    await confirm(app)
    assert.equal(r.net.events.size, 1)
    assert.ok(traffic.every((x) => !x.referer && !x.cookie && !x.path.includes('join:')))
    await app.clean()
  },
)

test(
  'a first local profile can review an invitation on a locked or open screen without replacing a profile',
  options,
  async (t) => {
    const { site, url, traffic, r } = await setup(t)
    const app = await tab(site, phone)
    await app.enroll('Rin')
    await app.ready()
    await app.go()
    await app.click('.gateMore summary')
    await app.button('I have a group invitation')
    await paste(app, new URL(url).hash)
    await app.has('Unlock to review')
    await app.fill('password', phrase)
    await app.button('Unlock')
    await app.has('Join this group?', 'dialog')
    await app.has('Rin', 'dialog')
    await app.button('Continue without joining')
    await app.button('Account and settings')
    await app.button('I have a group invitation')
    await paste(app, new URL(url).hash.slice(1))
    await app.has('Join this group?', 'dialog')
    assert.deepEqual(traffic, [])
    await confirm(app, false)
    assert.equal(r.net.events.size, 1)
    assert.equal([...r.net.people.values()][0].name, 'Rin')
    await app.clean()
  },
)

test(
  'a new profile can use a group invitation from home, Add device or Link up',
  options,
  async (t) => {
    const { site, url, traffic, r } = await setup(t)
    const app = await tab(site, { width: 320, height: 715 })
    await app.enroll('Rin')
    await app.ready()
    await app.has('group invitation', 'main')
    const firstScreen = await app.js('document.querySelector("main").innerText')
    assert.match(firstScreen, /Use it before linking. It won’t work afterward/)
    assert.ok(
      firstScreen.indexOf('I have a group invitation') < firstScreen.indexOf('Write a public post'),
    )
    assert.doesNotMatch(firstScreen, /eight words|QR code|both phones|Exchange updates/)
    assert.equal(await app.js('document.querySelector(".firstLinks button").innerText'), 'Link up')
    await app.button('My network')
    await app.has('connect your networks', 'main')
    assert.doesNotMatch(
      await app.js('document.querySelector("main").innerText'),
      /eight words|QR code|both phones/,
    )
    await app.button('Home')
    assert.equal(await app.js('document.querySelector(".networkCard, .sort, .topics")'), null)
    assert.equal(
      await app.js('document.documentElement.scrollWidth===document.documentElement.clientWidth'),
      true,
    )
    await app.snap('first-invitation')
    await app.button('Write a public post')
    await app.has('until you share updates or use a group invitation', 'dialog')
    const editor = await app.js('document.querySelector("dialog").innerText')
    assert.ok(editor.indexOf('use a group invitation') < editor.indexOf('Post publicly'))
    assert.match(editor, /Anyone with a copy can pass this post on/)
    await app.closeModal()
    await app.button('Account and settings')
    await app.button('Devices')
    await app.button('Add device')
    await app.has('before adding a device', 'dialog')
    await app.button('I have a group invitation')
    await paste(app, url)
    await app.has('Join this group?', 'dialog')
    await app.button('Continue without joining')
    assert.deepEqual(traffic, [])
    await app.button('Link up')
    await app.has('Use it before linking. It won’t work afterward.', 'dialog')
    assert.doesNotMatch(
      await app.js('document.querySelector("dialog").innerText'),
      /Use offline exchange|public history/,
    )
    assert.ok(
      await app.js(
        'document.querySelector("dialog form button").getBoundingClientRect().bottom <= innerHeight',
      ),
    )
    await app.button('I have a group invitation')
    await paste(app, url)
    await app.has('Join this group?', 'dialog')
    await app.button('Continue without joining')
    await app.button('I have a group invitation')
    await paste(app, url)
    await app.has('Join this group?', 'dialog')
    assert.deepEqual(traffic, [])
    await confirm(app, false)
    await app.has('Invite your first friend', 'main')
    assert.equal(await app.js('document.querySelector(".firstLinks")'), null)
    assert.equal(r.net.events.size, 1)
    await app.clean()
  },
)

test(
  'anyone can share the site without copying a private address, joining or making a link',
  options,
  async (t) => {
    const { site, traffic, r } = await setup(t)
    const app = await tab(site, { width: 320, height: 640 })
    await app.button('I have a group invitation')
    await app.click('dialog[open] details.localSetup summary')
    await app.has('The host sends the first one', 'dialog[open]')
    await app.closeModal()
    await app.enroll('Private name')
    await app.ready()
    await app.js(`
    Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.sent=data}})
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copied=text}}})
    history.replaceState({},'', '/?example=test#private-address')
    true
  `)
    await app.button('My network')
    await app.button('Invite someone')
    await app.has('Anyone can make a profile', 'dialog')
    assert.equal(await app.js('typeof window.sent'), 'undefined')
    await app.button('Share')
    await app.wait('!!window.sent')
    const { url, text } = await app.js('window.sent')
    assert.equal(url, new URL('/', site.url).href)
    assert.match(text, /next time we meet/)
    assert.doesNotMatch(text, /Private name|private-address|example=test/)
    await app.button('Copy message')
    await app.wait('!!window.copied')
    assert.equal(await app.js('window.copied'), text + ' ' + url)
    await app.js("Object.defineProperty(navigator,'clipboard',{value:undefined});true")
    await app.button('Copy message')
    await app.wait('document.activeElement.name==="introMessage"')
    assert.equal(await app.js('document.activeElement.value'), text + ' ' + url)
    await app.click('dialog details.localSetup summary')
    await app.has('Use yours before linking up', 'dialog')
    await app.snap('invite-share')
    await app.button('Link up')
    await app.has('Link up in person', 'dialog')
    await app.closeModal()
    await app.button('Account and settings')
    await app.button('Invite someone')
    assert.doesNotMatch(
      await app.js('document.querySelector("dialog").innerText'),
      /Make one invitation/,
    )
    assert.deepEqual(traffic, [])
    assert.equal(r.net.events.size, 0)
    await app.clean()
  },
)
