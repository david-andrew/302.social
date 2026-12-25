// SPDX-License-Identifier: AGPL-3.0-only
// Real, independent browser stores, loopback carrier and a test-only site
// configuration. Neither the public inbox nor the room service is contacted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tab, phrase } from './flows.mjs'
import { unlockHere } from './people-site.mjs'
import { pair, secondPhrase, deviceMenu } from './pair.mjs'
import { fixture } from './browser.mjs'
import { serve } from '../server.mjs'
import { choosePhoto } from './chat-media.mjs'

const phone = { width: 360, height: 760 }
const script = fileURLToPath(new URL('../sync/inbox.py', import.meta.url))
async function setup(t) {
  const html = await readFile(new URL('../docs/index.html', import.meta.url), 'utf8')
  let host
  const site = await fixture(t, (req, res) => {
    if (req.url === '/app/inbox-service.js')
      return res
        .writeHead(200, { 'Content-Type': 'text/javascript' })
        .end(
          'export const inboxURL=location.search==="?legacy"?"":' +
            JSON.stringify(host + '/302-sync/v1/box'),
        )
    if (['/', '/index.html', '/?legacy'].includes(req.url))
      return res
        .writeHead(200, { 'Content-Type': 'text/html' })
        .end(html.replace('connect-src ', 'connect-src ' + host + ' '))
    return serve(req, res)
  })
  const directory = join(site.profile, 'inbox')
  const child = spawn(
    'python3',
    ['-IB', script, '--port', '0', '--origin', site.url, '--directory', directory],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, 'exit')
    child.kill('SIGTERM')
    await done
  })
  const [line] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(6000) })
  host = 'http://127.0.0.1:' + line.toString().match(/port (\d+)/)[1]
  async function files() {
    const names = (await readdir(directory)).filter((name) => name.startsWith('box-'))
    return Promise.all(names.map((name) => readFile(join(directory, name))))
  }
  return { site, files }
}
async function reopen(site, p, password, options = {}) {
  const next = await tab(site, { ...options, context: p.context })
  await unlockHere(next, password)
  return next
}
async function post(p, text, privateItem = false) {
  await p.button('Write a post')
  await p.fill('text', text)
  if (privateItem)
    await p.js(
      `(()=>{const f=document.querySelector('select[name=audience]');f.value='self';f.dispatchEvent(new Event('change',{bubbles:true}))})()`,
    )
  await p.button(privateItem ? 'Save for me' : 'Post publicly')
  await p.has(text, 'main .feed')
  await p.wait('!document.querySelector("dialog[open]")')
}
const ready = (p) =>
  p.wait(
    'document.querySelector("main .inboxSummary")?.textContent==="Ready for your other device"',
    15000,
  )
const saved = (p) =>
  p.wait(
    'document.querySelector("main .inboxSummary")?.textContent==="Saved on both devices"',
    30000,
  )
const noOverflow = async (p) =>
  assert.equal(await p.js('document.body.scrollWidth<=innerWidth'), true)

test('automatic sync carries successive posts, a private post and a pet photo when the two devices open at different times', async (t) => {
  const { site, files } = await setup(t)
  let laptop = await tab(site)
  let mobile = await tab(site, phone)
  await laptop.enroll('Mika')
  await post(laptop, 'Before I added my phone')
  await pair(laptop, mobile)
  await laptop.close()
  await post(mobile, 'Sunrise at the garden')
  await ready(mobile)
  await post(mobile, 'Private shopping list', true)
  await ready(mobile)
  await mobile.button('Profile')
  await mobile.button('Relationships, pets & communities')
  await mobile.button('Add a pet')
  await mobile.fill('cardName', 'Hazelnut')
  await mobile.button('Add to my profile')
  await mobile.has('Hazelnut', 'dialog h2')
  await mobile.button('Add a photo')
  await choosePhoto(mobile)
  await mobile.fill('caption', 'Catching the late sun')
  await mobile.button('Post publicly and add photo')
  await mobile.wait('document.querySelector("dialog .petPicture img")?.naturalWidth>0', 25000)
  await mobile.closeModal()
  await mobile.button('Home')
  await ready(mobile)
  await mobile.snap('sync-pickup')
  await mobile.button('Sync my devices')
  await mobile.has('Ready for pickup', 'dialog')
  await mobile.snap('sync-waiting')
  await noOverflow(mobile)
  await mobile.closeModal()
  await mobile.close()
  const queued = await files()
  assert.ok(queued.some((b) => b.length > 228))
  for (const packet of queued) {
    for (const fragment of [
      'Mika',
      'Sunrise at the garden',
      'Hazelnut',
      'Catching the late sun',
      'Private shopping list',
      phrase,
      secondPhrase,
      'llap:',
      'data:image/',
    ])
      assert.equal(packet.includes(fragment), false)
  }
  laptop = await reopen(site, laptop, phrase)
  await laptop.has('Private shopping list', 'main .feed')
  await laptop.has('Sunrise at the garden', 'main .feed')
  await laptop.has('Before I added my phone', 'main .feed')
  await laptop.button('Profile')
  await laptop.has('Hazelnut', '.profileBonds')
  await laptop.button('Open Hazelnut · Caregiver')
  await laptop.wait('document.querySelector("dialog .petPicture img")?.naturalWidth>0')
  await laptop.closeModal()
  await laptop.button('Home')
  await post(laptop, 'Evening on the laptop')
  await ready(laptop)
  await laptop.close()
  mobile = await reopen(site, mobile, secondPhrase, phone)
  await mobile.has('Evening on the laptop', '.feed')
  await noOverflow(mobile)
  await mobile.clean()
})

test('existing linked browsers start syncing without relinking and stop when turned off', async (t) => {
  const { site, files } = await setup(t)
  let a = await tab(site, { startPath: '/?legacy' })
  let b = await tab(site, { ...phone, startPath: '/?legacy' })
  await a.enroll('Elise')
  await pair(a, b)
  await post(a, 'Already here')
  await post(b, 'Only on the phone so far')
  await a.close()
  await b.close()
  a = await reopen(site, a, phrase)
  b = await reopen(site, b, secondPhrase, phone)
  // Neither browser asks. Unlocking a linked device is enough.
  for (const p of [a, b]) {
    await p.wait('!!document.querySelector("main .inboxSummary")', 15000)
    assert.equal(await p.js('!!document.querySelector(".syncOffer")'), false)
  }
  await noOverflow(b)
  // Both opened together, so the first copy can arrive on the next check.
  await a.wait(
    'document.querySelector(".feed").innerText.includes("Only on the phone so far")',
    20000,
  )
  await b.wait('document.querySelector(".feed").innerText.includes("Already here")', 16000)
  await saved(a)
  await saved(b)
  assert.equal((await files()).filter((b) => b.length > 228).length, 0)
  await b.snap('sync-saved')
  await b.button('Sync my devices')
  await b.button('Turn off automatic sync here')
  await b.has('Turn on sync', 'dialog')
  await b.closeModal()
  await b.close()
  b = await reopen(site, b, secondPhrase, phone)
  assert.equal(await b.js('!!document.querySelector(".syncOffer,.inboxSummary")'), false)
  await post(b, 'Held back')
  await a.button('Sync my devices')
  await a.button('Check now')
  await a.closeModal()
  assert.equal(await a.js('document.body.innerText.includes("Held back")'), false)
  await b.button('Sync my devices')
  await b.button('Turn on sync')
  await b.closeModal()
  await a.wait('document.querySelector(".feed").innerText.includes("Held back")', 15000)
  await a.clean()
  await b.clean()
})

test('an interrupted upload retries from the encrypted browser copy after unlock', async (t) => {
  const { site } = await setup(t)
  let a = await tab(site)
  let b = await tab(site, phone)
  await a.enroll('Oak')
  await pair(a, b)
  await a.close()
  await ready(b)
  await b.js(`(()=>{
    const send=window.fetch.bind(window)
    window.fetch=(url,options)=>{
      if (options?.method==='PUT' && url.endsWith('/302-sync/v1/box')) return Promise.reject(new TypeError('Disconnected'))
      return send(url,options)
    }
  })()`)
  await post(b, 'Just before losing reception')
  await b.has('Can’t sync yet · Will retry', '.inboxSummary')
  await b.close()
  b = await reopen(site, b, secondPhrase, phone)
  await ready(b)
  await b.close()
  a = await reopen(site, a, phrase)
  await a.has('Just before losing reception', '.feed')
  assert.equal(
    await a.js(
      '[...document.querySelectorAll(".postText")].filter(p=>p.innerText==="Just before losing reception").length',
    ),
    1,
  )
  await a.clean()
})

test('removing a device replaces its waiting copy with a signed stop before its next unlock', async (t) => {
  const { site, files } = await setup(t)
  const a = await tab(site)
  let b = await tab(site, phone)
  await a.enroll('Rivers')
  await pair(a, b)
  await b.close()
  await post(a, 'Waiting, but not picked up')
  await ready(a)
  const waiting = await files()
  await deviceMenu(a)
  await a.button('Remove')
  await a.fill('currentPassword', phrase)
  await a.button('Remove device')
  await a.has('Device removed', 'dialog')
  await a.closeModal()
  const stillWaiting = async () =>
    (await files()).some((file) => file.length > 400 && waiting.some((old) => old.equals(file)))
  const start = Date.now()
  while (await stillWaiting()) {
    if (Date.now() - start > 8000) throw Error('The waiting copy was not replaced')
    await new Promise((resolve) => setTimeout(resolve, 60))
  }
  b = await tab(site, { ...phone, context: b.context })
  await b.fill('password', secondPhrase)
  await b.button('Unlock')
  await b.has('This device no longer has access.', '.gate')
  await b.fill('password', secondPhrase)
  await b.button('Unlock')
  await b.has('This device no longer has access.', 'main')
  assert.equal(await b.js('document.body.innerText.includes("Waiting, but not picked up")'), false)
  await b.clean()
})

test('a slow upload cannot mark a newer post ready, and the next send skips a confirmed photo', async (t) => {
  const { site } = await setup(t)
  const a = await tab(site)
  let b = await tab(site, phone)
  await a.enroll('Basil')
  await pair(a, b)
  await b.close()
  await ready(a)
  await a.js(`(()=>{
    const send = window.fetch.bind(window)
    window.writes = []
    window.fetch=async (url,options)=>{
      const response=await send(url,options)
      if(options?.method==='PUT' && url.endsWith('/302-sync/v1/box')){
        const number=writes.length
        writes.push(options.body.byteLength)
        if(number<2) await new Promise(resolve=>{window.allowUpload=resolve})
      }
      return response
    }
  })()`)
  await a.button('Write a post')
  await a.fill('text', 'First post picked a photo')
  await choosePhoto(a)
  await a.wait('document.querySelector("dialog img.preview")?.naturalWidth>0')
  await a.fill('alt', 'Coffee with a friend')
  await a.button('Post publicly')
  await a.wait('writes.length===1')
  await post(a, 'Second post while the first is still sending')
  await a.js('allowUpload()')
  await a.wait('writes.length===2')
  await a.has('Syncing changes…', '.inboxSummary')
  await a.js('allowUpload()')
  await ready(a)
  b = await reopen(site, b, secondPhrase, phone)
  await b.has('First post picked a photo', '.feed')
  await b.has('Second post while the first is still sending', '.feed')
  await saved(a)
  await b.close()
  await post(a, 'A small change after a receipt')
  await ready(a)
  const writes = await a.js('writes')
  assert.ok(writes.at(-1) < writes[0] / 2)
  await a.clean()
})

test('two linked devices discover each other and sync while the original is closed', async (t) => {
  const { site, files } = await setup(t)
  let a = await tab(site)
  let b = await tab(site, phone)
  let c = await tab(site)
  await a.enroll('Parker')
  await pair(a, b)
  await b.close()
  await pair(a, c, '', false, { name: 'Travel phone' })
  await c.close()
  await post(a, 'one before shutting down')
  // The first linked phone was closed when the original approved the next one.
  const waiting = async (p) =>
    p.wait(
      'document.querySelector(".inboxSummary")?.textContent==="Waiting for your devices"',
      18000,
    )
  await waiting(a)
  await a.close()
  c = await reopen(site, c, secondPhrase)
  await c.has('one before shutting down', '.feed')
  await post(c, 'from my new phone')
  await waiting(c)
  await c.close()
  b = await reopen(site, b, secondPhrase, phone)
  await b.wait('document.querySelector(".feed")?.innerText.includes("from my new phone")', 20000)
  await b.has('one before shutting down', '.feed')
  await post(b, 'a note for later', true)
  await waiting(b)
  await b.close()
  c = await reopen(site, c, secondPhrase)
  await c.has('a note for later', '.feed')
  await waiting(c)
  a = await reopen(site, a, phrase)
  b = await reopen(site, b, secondPhrase, phone)
  await a.has('a note for later', '.feed')
  await a.has('from my new phone', '.feed')
  await Promise.all(
    [a, b, c].map((p) =>
      p.wait(
        'document.querySelector(".inboxSummary")?.textContent==="Saved on all your devices"',
        50000,
      ),
    ),
  )
  const rows = await files()
  assert.equal(rows.length, 6)
  for (const file of rows)
    assert.ok(file.length < 228, 'Acknowledged packets should have been removed')
  for (const p of [a, b, c]) await p.clean()
})
