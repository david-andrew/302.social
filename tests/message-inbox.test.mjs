// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { tab, connect, transfer } from './flows.mjs'
import { unlockHere } from './people-site.mjs'
import { inboxSite } from './inbox-site.mjs'
import { pair, waitForSync } from './pair.mjs'

async function friends(t, legacy = false) {
  const { site, files } = await inboxSite(t)
  const a = await tab(site, { width: 360, height: 760, startPath: legacy ? '/?legacy' : '/' })
  const b = await tab(site, { startPath: legacy ? '/?legacy' : '/' })
  await a.enroll('Arden')
  await b.enroll('Brook')
  await connect(a, b)
  return { site, files, a, b }
}
async function chat(p) {
  await p.button('Messages')
  await p.button('Message')
  await p.wait('!!document.querySelector("dialog [name=text]")')
}
async function send(p, text) {
  await p.fill('text', text)
  await p.button('Send message')
  await p.has(text, '.bubbles')
}
async function reopen(site, p) {
  const next = await tab(site, { context: p.context })
  await unlockHere(next)
  return next
}
const settled = (p, text, n = 1) =>
  p.wait(
    `[...document.querySelectorAll('.copyStatus summary')].filter(el=>el.textContent===${JSON.stringify(text)}).length===${n}`,
    15000,
  )

test('two new friends can send while one is away, close the sender and pick up both messages once', async (t) => {
  const { site, files, a, b } = await friends(t)
  await b.close()
  await chat(a)
  await send(a, 'The first train leaves at nine')
  await settled(a, 'Ready for pickup')
  await send(a, 'I have two tickets')
  await settled(a, 'Ready for pickup', 2)
  await a.snap('ready')
  const copies = await files()
  assert.equal(copies.length, 1)
  assert.ok(!copies[0].includes('train') && !copies[0].includes('Arden'))
  await a.close()
  const reader = await reopen(site, b)
  await chat(reader)
  for (const line of ['first train', 'two tickets']) await reader.has(line, '.bubbles')
  const sender = await reopen(site, a)
  await chat(sender)
  await settled(sender, 'Seen', 2)
  await send(sender, 'Third message')
  await reader.has('Third message', '.bubbles')
  assert.equal(
    await reader.js('document.querySelector(".bubbles").innerText.split("two tickets").length'),
    2,
  )
  await reader.clean()
  await sender.clean()
})

test('opening both upgraded profiles delivers a recent chat automatically and never sends a draft', async (t) => {
  const { site, files, a, b } = await friends(t, true)
  await chat(a)
  await a.fill('text', 'Earlier message')
  await a.button('Save to chat')
  await a.has('Earlier message', '.bubbles')
  await a.fill('text', 'Unsent thought')
  await a.has('Draft saved', 'dialog')
  await a.close()
  await b.close()
  assert.equal((await files()).length, 0)
  const reader = await tab(site, { context: b.context })
  // Open the chat during the first empty home-screen check.
  await reader.js(`(() => {
    const original = fetch
    window.fetch = async (url, options) => {
      const response = await original(url, options)
      if (options?.method === 'GET' && !window.finishCheck)
        await new Promise(resolve => window.finishCheck = resolve)
      return response
    }
  })()`)
  await unlockHere(reader)
  await reader.wait('!!window.finishCheck')
  await chat(reader)
  const writer = await reopen(site, a)
  assert.equal(
    await writer.js('document.body.innerText.includes("Turn on message delivery")'),
    false,
  )
  await writer.button('Messages')
  await writer.has('Ready for pickup', '.outboundState')
  await writer.click('.threadList button')
  await writer.has('Send message', 'dialog')
  assert.equal(
    await writer.js(
      'document.querySelector("dialog").innerText.includes("Turn on message delivery")',
    ),
    false,
  )
  assert.equal(
    await writer.js('document.querySelector("dialog [name=text]").value'),
    'Unsent thought',
  )
  await reader.js('window.finishCheck()')
  await reader.has('Earlier message', '.bubbles')
  await send(reader, 'Got it')
  await writer.has('Got it', '.bubbles')
  assert.equal(
    await reader.js('document.querySelector(".bubbles").innerText.includes("Unsent thought")'),
    false,
  )
  await reader.clean()
  await writer.clean()
})

test('a three-person chat reaches both friends even when the first friend missed the second link', async (t) => {
  const { site, a, b } = await friends(t)
  const c = await tab(site)
  await c.enroll('Cam')
  await b.close()
  await connect(a, c)
  await a.button('Messages')
  await a.button('New group')
  await a.click('.groupPicker input:not(:checked)')
  await a.click('.groupPicker input:not(:checked)')
  await a.fill('group', 'Travel plans')
  await a.button('Start conversation')
  await send(a, 'Sunday works for us')
  await a.wait(
    `[...document.querySelectorAll('.copyStatus summary')].some(e=>/Ready for pickup|1 of 2 delivered/.test(e.textContent))`,
    15000,
  )
  const reader = await reopen(site, b)
  for (const p of [c, reader]) {
    await p.button('Messages')
    await p.wait('document.querySelector("main").innerText.includes("Sunday works for us")', 12000)
    await p.click('.threadList button')
    await p.has('Sunday works for us', '.bubbles')
  }
  await settled(a, 'Seen by 2 of 2')
  await a.click('.copyStatus summary')
  await a.has('Brook', '.copyStatus small')
  await a.has('Cam', '.copyStatus small')
  await a.snap('group-seen')
  await send(reader, 'See you then')
  await c.has('See you then', '.bubbles')
  await a.has('See you then', '.bubbles')
  await settled(reader, 'Seen by 2 of 2')
  await c.button('React to message')
  await c.button('React with 🎉')
  for (const p of [a, reader]) {
    await p.has('🎉', '.reactionChip')
    assert.equal(await p.js('document.querySelectorAll(".messageLine").length'), 2)
    await p.click('.reactionChip')
    await p.has('Cam', '.reactionNames')
  }
  for (const p of [reader, a, c]) await p.clean()
})

test('an interrupted send retries on unlock and turning off delivery prevents pickup', async (t) => {
  const { site, a, b, files } = await friends(t)
  await b.button('Account and settings')
  await b.button('Message delivery')
  await b.button('Turn off message delivery')
  await b.closeModal()
  await b.button('Messages')
  await chat(a)
  await a.js(
    `(()=>{const original=fetch;window.fetch=(url,options)=>options?.method==='PUT'?Promise.reject(Error('interrupted')):original(url,options)})()`,
  )
  await send(a, 'Left by the window')
  await settled(a, 'Waiting to retry')
  await a.close()
  assert.equal((await files()).length, 0)
  const sender = await reopen(site, a)
  await chat(sender)
  await settled(sender, 'Ready for pickup')
  assert.ok(!(await b.js('document.body.innerText.includes("Left by the window")')))
  await b.button('Account and settings')
  await b.button('Message delivery')
  await b.button('Turn on message delivery')
  await b.closeModal()
  await b.has('Left by the window', 'main')
  await b.clean()
  await sender.clean()
})

test('a second send during the first upload reaches the same offline recipient', async (t) => {
  const { site, a, b } = await friends(t)
  await b.close()
  await chat(a)
  await a.js(`(() => {
    const original = fetch
    window.fetch = (url, options) => {
      if (options?.method === 'PUT' && !window.hold)
        return new Promise(resolve => window.hold = () => resolve(original(url, options)))
      return original(url, options)
    }
  })()`)
  await send(a, 'Meet at the station')
  await a.wait('!!window.hold')
  await send(a, 'Use the east entrance')
  await a.js('window.hold()')
  await settled(a, 'Ready for pickup', 2)
  await a.close()
  const reader = await reopen(site, b)
  await chat(reader)
  await reader.has('Meet at the station', '.bubbles')
  await reader.has('Use the east entrance', '.bubbles')
  await reader.clean()
})

test('a friend can reach an unlocked linked phone and the laptop that was away during the meeting', async (t) => {
  const { site } = await inboxSite(t)
  const laptop = await tab(site)
  const phone = await tab(site, { width: 360, height: 760 })
  const friend = await tab(site)
  await laptop.enroll('River')
  await pair(laptop, phone)
  await laptop.close()
  await friend.enroll('Rowan')
  await connect(phone, friend)
  await phone.button('Messages')
  await chat(friend)
  await send(friend, 'Your message arrived')
  await phone.wait(
    'document.querySelector("main").innerText.includes("Your message arrived")',
    15000,
  )
  await phone.click('.threadList button')
  await phone.has('Your message arrived', '.bubbles')
  await send(phone, 'Reply from the phone')
  await friend.has('Reply from the phone', '.bubbles')
  await phone.closeModal()
  await phone.button('Home')
  await waitForSync(phone, 'Waiting for pickup')
  await phone.close()
  await friend.close()
  const other = await reopen(site, laptop)
  await other.button('Messages')
  await other.wait(
    'document.querySelector("main").innerText.includes("Reply from the phone")',
    15000,
  )
  await other.click('.threadList button')
  await other.has('Your message arrived', '.bubbles')
  await other.clean()
})

test('emoji reactions travel with encrypted messages, keep drafts and can be changed or removed', async (t) => {
  const { site, a, b } = await friends(t)
  await chat(a)
  await chat(b)
  await send(b, 'Meet at noon?')
  await a.has('Meet at noon?', '.bubbles')
  await a.fill('text', 'Unsent reply')
  await a.button('React to message')
  await a.wait('document.querySelectorAll(".emojiPicker button").length===36')
  assert.ok(
    await a.js(
      'document.querySelector(".emojiPicker").scrollWidth<=document.querySelector(".emojiPicker").clientWidth',
    ),
  )
  await a.snap('reaction-picker')
  await a.button('React with ❤️')
  await a.has('❤️', '.reactionChip')
  await b.has('❤️', '.reactionChip')
  assert.equal(await a.js('document.querySelector("dialog [name=text]").value'), 'Unsent reply')
  await a.click('.reactionChip')
  await a.button('React with 🖖')
  await b.has('🖖', '.reactionChip')
  await b.button('React to message')
  await b.button('React with 🖖')
  await a.has('🖖 2', '.reactionChip')
  await a.snap('reaction-message')
  await a.close()
  const reopened = await reopen(site, a)
  await chat(reopened)
  await reopened.has('🖖 2', '.reactionChip')
  await reopened.click('.reactionChip')
  await reopened.button('Remove my reaction')
  await b.wait('document.querySelector(".reactionChip")?.textContent==="🖖"')
  await b.click('.reactionChip')
  await b.button('Remove 🖖')
  await reopened.wait(
    'document.querySelector(".reactAction")&&!document.querySelector(".reactionChip")',
  )
  for (const p of [reopened, b]) {
    assert.equal(await p.js('document.querySelectorAll(".messageLine").length'), 1)
    await p.clean()
  }
})

test('previews only deliver, visible chat sends seen, and quiet reading stays private', async (t) => {
  const { a, b } = await friends(t)
  await chat(a)
  await b.button('Messages')
  await send(a, 'Lunch?')
  await b.wait('document.querySelector(".threadPreview")?.innerText.includes("Lunch?")', 12000)
  await settled(a, 'Delivered')
  assert.equal(
    await a.js('document.querySelectorAll("[data-mark=delivered] .messageTicks svg").length >= 2'),
    true,
  )
  await a.fill('text', 'Draft stays here')
  await a.js('window.originalComposer=document.querySelector("dialog [name=text]");true')
  await b.click('.openChat')
  await settled(a, 'Seen')
  assert.equal(await a.js('document.querySelector("dialog [name=text]").value'), 'Draft stays here')
  assert.ok(await a.js('window.originalComposer===document.querySelector("dialog [name=text]")'))
  await a.snap('seen')
  await b.closeModal()
  await b.button('Account and settings')
  await b.button('Message delivery')
  await b.click('[name=readReceipts]')
  await b.has('Read receipts off.')
  await b.closeModal()
  await b.click('.openChat')
  await send(a, 'Tomorrow?')
  await b.has('Tomorrow?', '.bubbles')
  await b.wait('!document.querySelector("nav [data-unread]")')
  await settled(a, 'Delivered')
  await send(b, 'Yes')
  await a.has('Yes', '.bubbles')
  await settled(a, 'Seen')
  assert.equal(await a.js('document.querySelectorAll(".messageLine").length'), 3)
  await a.clean()
  await b.clean()
})

test('a letter needs to be opened before it gets a seen receipt', async (t) => {
  const { a, b } = await friends(t)
  await chat(a)
  await chat(b)
  await a.button('Letter')
  await a.fill('subject', 'Postcard')
  await a.fill('text', 'Greetings!')
  await a.button('Send letter')
  await b.has('Postcard', '.privateLetter')
  await settled(a, 'Delivered')
  await b.click('.privateLetter summary')
  await b.has('Greetings!', '.privateLetter')
  await settled(a, 'Seen')
  await a.closeModal()
  await a.has('Seen', '.outboundState')
  await a.clean()
  await b.clean()
})

test('a new send during pickup is read again without acknowledging the wrong packet', async (t) => {
  const { a, b, site } = await friends(t)
  await chat(a)
  await chat(b)
  await b.js(`(()=>{
    const request=fetch
    window.fetch=(url,options)=>{
      if(options?.method==="DELETE" && !window.ack)
        return new Promise(resolve=> window.ack=()=>resolve(request(url,options)))
      return request(url,options)
    }
  })()`)
  await send(a, 'First check')
  await b.wait('!!window.ack')
  await send(a, 'Second check')
  await a.wait(
    'document.querySelector(".messageLine:last-child summary")?.textContent==="Ready for pickup"',
  )
  await b.js('window.ack()')
  await b.has('Second check', '.bubbles')
  await settled(a, 'Seen', 2)
  assert.equal(await b.js('document.querySelectorAll(".messageLine").length'), 2)
  assert.match(site.errors.shift(), /412 \(Precondition Failed\)/)
  await a.clean()
  await b.clean()
})

test('open direct contacts see each other without a message, and online status expires', async (t) => {
  const { a, b, files } = await friends(t)
  await a.button('Messages')
  await b.button('Messages')
  for (const p of [a, b])
    await p.wait('!!document.querySelector(".contactList .onlineNow:not([hidden])")', 24000)
  assert.equal((await files()).length, 0)
  await a.snap('online-contacts')
  await a.button('Message')
  await a.has('Online', 'dialog h2')
  await a.snap('online-chat')
  await chooseAudience(b, 'off')
  await b.has('Online', '.contactList')
  await b.button('Message')
  await send(b, 'Still available')
  await a.has('Still available', '.bubbles')
  await a.wait('!document.querySelector("dialog .onlineNow:not([hidden])")', 41000)
  await a.clean()
  await b.clean()
})

async function chooseAudience(b, value) {
  await b.button('Account and settings')
  await b.click('.settingsMore:has([name=presence]) summary')
  assert.equal(await b.js('document.querySelector("[name=presence]").value'), 'known')
  await b.js(`(() => {
    const list = document.querySelector('[name=presence]')
    list.value = ${JSON.stringify(value)}
    list.dispatchEvent(new Event('change'))
  })()`)
  await b.has('Saved on this device.')
  await b.closeModal()
}

test('a wider audience lets a friend of a friend see me without sharing back', async (t) => {
  const { site, a, b } = await friends(t)
  const c = await tab(site)
  await c.enroll('Cam')
  await connect(a, c)
  await transfer(a, b)
  for (const p of [b, c]) {
    await p.button('Messages')
    await p.wait('document.querySelectorAll(".contactList .person").length === 2')
    await p.wait(
      '!!document.querySelector(".contactList .person:first-child .onlineNow:not([hidden])")',
      24000,
    )
  }
  const distant =
    '!!document.querySelector(".contactList .person:last-child .onlineNow:not([hidden])")'
  assert.equal(await c.js(distant), false)
  await chooseAudience(b, 'two')
  await c.wait(distant, 24000)
  assert.equal(await b.js(distant), false)
  for (const p of [a, b, c]) await p.clean()
})

test('requests to confirm you know each other travel both ways without a meeting or chat bubble', async (t) => {
  const { site, a, b } = await friends(t)
  const c = await tab(site, { width: 360, height: 740 })
  await c.enroll('Cam')
  await connect(a, c)
  await transfer(a, b)
  await b.button('My network')
  await b.click('.peopleList [title=Cam]')
  await b.button('We know each other')
  await b.button('Send request')
  await b.has('Request sent', 'dialog')
  await c.wait(`!!document.querySelector("[aria-label='Review request from Brook']")`, 24000)
  await c.button('Review request from Brook')
  await c.has('Brook', 'dialog')
  await c.snap('request')
  await c.button('Yes, we know each other')
  await c.wait('!document.querySelector("dialog[open]")')
  await b.wait('document.querySelector("dialog")?.innerText.includes("You know each other")', 24000)
  await b.has('Link in person', 'dialog')
  await b.wait('!!document.querySelector("dialog .onlineNow:not([hidden])")', 24000)
  await b.closeModal()
  await c.button('Messages')
  assert.equal(await c.js('document.querySelectorAll(".threadList .openChat").length'), 0)
  await c.has('You know each other · ', '.contactList')
  await c.button('Home')
  await c.button('Write a post')
  await c.fill('text', 'For the people I know')
  await c.js(
    `(()=>{const f=document.querySelector('select[name=audience]');f.value='known';f.dispatchEvent(new Event('change'))})()`,
  )
  await c.has('2 people can see this', 'dialog')
  await c.click('.readerInfo summary')
  await c.has('Brook', '.readerList')
  await c.snap('known')
  await c.button('Share post')
  await c.wait('!document.querySelector("dialog[open]")')
  await b.click('.peopleList [title=Cam]')
  await b.button('You know each other')
  await b.button('Remove confirmation')
  await b.has('We know each other', 'dialog')
  await c.button('My network')
  await c.wait(
    '!document.querySelector(".peopleList").innerText.includes("You know each other · ")',
    24000,
  )
  await c.click('[name=knownOnly]')
  assert.equal(await c.js('document.querySelectorAll(".peopleList .person").length'), 1)
  for (const p of [a, b, c]) await p.clean()
})

test('a failed message check stays visible until a successful retry in the same dialog', async (t) => {
  const { a, b } = await friends(t)
  await a.button('Account and settings')
  await a.button('Message delivery')
  await a.js(`(() => {
    const send = window.fetch.bind(window)
    window.fetch = (url, options) => {
      if (options?.method === 'GET' && url.endsWith('/302-sync/v1/box'))
        return Promise.reject(new TypeError('No connection'))
      return send(url, options)
    }
    window.restoreConnection = () => { window.fetch = send }
  })()`)
  await a.button('Check now')
  await a.has('Couldn’t check all messages', 'dialog')
  await a.has('Couldn’t finish checking', 'dialog .toast')
  await a.js('window.restoreConnection()')
  await a.button('Check now')
  await a.has('Checked just now', 'dialog .toast')
  assert.doesNotMatch(await a.js('document.querySelector("dialog").innerText'), /Couldn’t check/)
  await a.has('Message delivery', 'dialog h2')
  await a.clean()
  await b.clean()
})
