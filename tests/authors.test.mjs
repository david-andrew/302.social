// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture } from './browser.mjs'
import { tab, phrase } from './flows.mjs'
import { identity } from '../docs/protocol/events.js'
import { Network } from '../docs/protocol/network.js'
import { publishAuthor, readAuthor } from '../docs/protocol/author.js'
import { readingCopy, readWriterFile, maxReadingBytes } from '../docs/app/edition.js'
import { utf } from '../docs/protocol/codec.js'

const edition = async (name) => {
  const net = new Network()
  const me = await identity()
  async function add(body) {
    return net.ingest(await net.make(me, body))
  }
  await add({ type: 'profile', name, bio: 'Read at your own pace', box: me.box })
  return async (text) => {
    const event = await add({ type: 'post', text, topic: 'Outdoors', place: 'West Beach' })
    return publishAuthor(net, me, [event.id])
  }
}

test('a writer shares just one post and a reader opens the link before signing up', async (t) => {
  const site = await fixture(t)
  const w = await tab(site),
    r = await tab(site, { width: 360, height: 780 })
  await w.enroll('Amara')
  for (const text of ['Leave this out', 'A garden in bloom']) {
    await w.button('New post')
    await w.fill('text', text)
    await w.button('Post publicly')
    await w.has(text, 'main')
  }
  await w.button('Profile')
  await w.button('Share my posts')
  await w.click('dialog [name=selection]')
  await w.has('1 post selected', 'dialog')
  await w.button('Prepare writer page')
  await w.has('Your writer page is ready', 'dialog')
  const link = await w.js('document.querySelector("[name=writerLink]").value')
  assert.ok(link.startsWith(site.url + '/#author=llap:author:1:'))
  const page = await readAuthor(new URL(link).hash.slice(8))
  assert.deepEqual(
    page.posts.map((e) => e.body.text),
    ['A garden in bloom'],
  )
  assert.ok(await w.js('!!document.querySelector("dialog canvas")'))
  await w.snap('writer-share')
  await r.wait('!!document.querySelector(".entry:not([hidden])")')
  await r.js('location.hash=' + JSON.stringify(new URL(link).hash))
  await r.has('A garden in bloom', 'dialog[open]')
  assert.equal(await r.js('location.hash'), '')
  assert.ok(!(await r.js('document.body.innerText.includes("Leave this out")')))
  await r.snap('writer-new')
  await r.button('Continue to follow')
  await r.fill('name', 'Noel')
  await r.fill('password', phrase)
  await r.click('[name=consent]')
  await r.button('Create profile')
  await r.button('Later in Settings')
  await r.has('Outside your network', 'dialog')
  await r.has('Open a newer link or file', 'dialog')
  await r.has('Following is private', 'dialog')
  await r.button('Add to Following')
  await r.has('A garden in bloom', 'main')
  await r.has('Reading only', 'main')
  assert.equal(await r.js('document.querySelectorAll("main .postActions button").length'), 1)
  await r.snap('writer-mobile')
  await r.button('Bookmark')
  await r.wait('!!document.querySelector("[aria-label=\\"Remove bookmark\\"]")')
  await r.button('View Amara')
  await r.has('neither of you can message the other', 'dialog')
  assert.ok(!(await r.js('document.querySelector("dialog").innerText.includes("Message")')))
  await r.closeModal()
  await r.click('.tabs button:first-child')
  await r.has('Link with your first friend')
  assert.ok(!(await r.js('document.querySelector("main").innerText.includes("A garden in bloom")')))
  await r.button('Saved')
  await r.has('A garden in bloom', 'main')
  await r.go('/')
  await r.fill('password', phrase)
  await r.button('Unlock')
  await r.ready()
  await r.button('Following')
  await r.has('A garden in bloom', 'main')
  await r.click('.post .byline .secondary')
  await r.has('Who would you like to read?', 'main')
  await r.button('Open a writer page')
  await r.fill('writer', link)
  await r.button('Preview page')
  await r.button('Add to Following')
  await r.has('A garden in bloom', 'main')
  await r.clean()
})

test('an external edition requires consent and is pinned to one writer even if the host changes', async (t) => {
  const site = await fixture(t)
  const r = await tab(site)
  await r.enroll('Robin')
  const writer = await edition('Sol')
  const other = await edition('Sol')
  const file = 'https://publisher.example/notes.json'
  const setPage = (page) =>
    r.js(
      'window.currentEdition=' +
        JSON.stringify(typeof page === 'string' ? page : JSON.stringify(page)),
    )
  await r.js(
    'window.req=[];const originalFetch=window.fetch;window.fetch=(url,opt)=>{if(String(url)!==' +
      JSON.stringify(file) +
      ')return originalFetch(url,opt);req.push([String(url),opt.credentials,opt.redirect,opt.referrerPolicy]);return Promise.resolve(new Response(window.currentEdition))}',
  )
  const first = await writer('First edition')
  await setPage(first)
  await r.button('Following')
  await r.button('Open a writer page')
  await r.fill('writer', file)
  await r.button('Preview page')
  await r.has(file, 'dialog')
  assert.deepEqual(await r.js('window.req'), [])
  await r.button('Check for posts')
  await r.has('First edition', 'dialog')
  await r.has('You choose when to check publisher.example', 'dialog')
  await r.button('Add to Following')
  await r.has('First edition', 'main')
  assert.deepEqual(await r.js('window.req'), [[file, 'omit', 'error', 'no-referrer']])
  await r.button('Check for updates')
  await setPage(await readingCopy(await writer('Second edition')))
  await r.button('Check selected pages')
  await r.has('New edition saved', 'dialog')
  await r.has('Second edition', 'main')
  assert.ok(!(await r.js('document.querySelector("main").innerText.includes("First edition")')))
  await setPage(first)
  await r.button('Check selected pages')
  await r.has('already have a newer', 'dialog')
  await setPage(await other('Other person'))
  await r.button('Check selected pages')
  await r.has('different writer', 'dialog')
  await r.button('Return to Following')
  await r.has('Second edition', 'main')
  await r.button('View Sol')
  await r.button('Forget address')
  await r.wait('!document.querySelector("dialog").innerText.includes("Forget address")')
  await r.closeModal()
  assert.equal(await r.js('window.req.length'), 4)
  assert.ok(!(await r.js('document.querySelector("main").innerText.includes("Check for updates")')))
  await r.clean()
})

async function choose(page, file) {
  const { root } = await page.send('DOM.getDocument')
  const { nodeId } = await page.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: 'dialog[open] input[type=file]',
  })
  await page.send('DOM.setFileInputFiles', { nodeId, files: [file] })
}
test('a writer downloads only the selected post and photo, a reader with scripts off opens it offline, and a guest checks it before signup', async (t) => {
  const site = await fixture(t)
  const w = await tab(site)
  await w.enroll('Ali & Bea')
  await w.button('New post')
  await w.fill('text', 'Do not include this post')
  await w.button('Post publicly')
  await w.has('Do not include this post', 'main')
  await w.button('New post')
  const words = 'Morning on the coast\nBring a mug & look for the benches by the water.'
  const alt = 'Kettle & a "pour over" <at dawn>'
  await w.fill('text', words)
  await w.button('Add a topic')
  await w.fill('topic', 'Outdoors')
  await w.button('Add a place')
  await w.fill('place', 'West Beach')
  await choose(w, fileURLToPath(new URL('./fixtures/photos/scene6.jpg', import.meta.url)))
  await w.fill('alt', alt)
  await w.button('Post publicly')
  await w.has('Morning on the coast', 'main')
  await w.button('Profile')
  await w.button('Share my posts')
  await w.click('dialog [name=selection]')
  await w.button('Prepare writer page')
  await site.call('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: site.profile,
    eventsEnabled: true,
    browserContextId: w.context,
  })
  await w.button('Save reading copy')
  const file = join(site.profile, 'writer.html')
  for (let n = 0; n < 150 && !existsSync(file); n++) await delay(25)
  const contents = await readFile(file)
  const page = await readWriterFile(contents)
  assert.deepEqual(
    page.posts.map((p) => p.body.text),
    [words],
  )
  assert.equal(page.profile.name, 'Ali & Bea')
  assert.equal(page.posts[0].body.alt, alt)
  const local = await site.page({ path: null, scripts: false, width: 360, height: 820 })
  await local.send('Network.enable')
  await local.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  })
  await local.go(pathToFileURL(file).href)
  assert.equal(await local.js('document.querySelector("h1").innerText'), 'Ali & Bea')
  assert.equal(await local.js('document.querySelector("article .writing").textContent'), words)
  assert.equal(await local.js('document.querySelector("img").alt'), alt)
  await local.wait('document.querySelector("article img").naturalWidth > 10')
  assert.equal(
    await local.js('document.querySelector(".tags").innerText'),
    '#Outdoors · West Beach',
  )
  assert.equal(
    await local.js('document.querySelectorAll("script,iframe,object,embed,form").length'),
    0,
  )
  assert.ok(await local.js('!document.body.innerText.includes("Do not include")'))
  await local.snap('reading-edition')
  await local.click('summary')
  await local.wait('document.querySelector("details").open')
  assert.equal(await local.js('document.querySelector("code").textContent'), page.author)
  for (const width of [320, 768, 1200]) {
    await local.size(width, 850)
    assert.ok(
      await local.js('document.documentElement.scrollWidth===document.documentElement.clientWidth'),
    )
  }
  const guest = await tab(site)
  await guest.wait('!!document.querySelector(".entry:not([hidden])")')
  await guest.click('#readWriter')
  await guest.has('No upload or account needed', 'dialog[open]')
  const changed = join(site.profile, 'changed.html')
  await writeFile(changed, contents.toString().replace('West Beach', 'East Beach'))
  await choose(guest, changed)
  await guest.has('differs from the signed edition', 'dialog[open]')
  await guest.click('.toast.problem')
  await choose(guest, file)
  await guest.has('Anyone can choose this name', 'dialog[open]')
  await guest.has('haven’t changed since they were signed', 'dialog[open]')
  await guest.has('Morning on the coast', 'dialog[open]')
  assert.ok(
    await guest.js('!document.querySelector("dialog[open]").innerText.includes("Do not include")'),
  )
  assert.equal(await guest.js('location.hash'), '')
  await guest.button('Continue to follow')
  await guest.fill('name', 'Ira')
  await guest.fill('password', phrase)
  await guest.click('[name=consent]')
  await guest.button('Create profile')
  await guest.button('Later in Settings')
  await guest.button('Add to Following')
  await guest.has('Morning on the coast', 'main')
  await guest.has('Reading only', 'main')
  await guest.clean()
})

test('a reading copy escapes text, carries exactly the signed data and rejects a changed rendering or different key', async () => {
  const write = await edition('Bee <&> "Bea"')
  const other = await edition('Bee <&> "Bea"')
  const original = await write('One <em>two</em> & three.\nمرحبا بالعالم')
  const html = await readingCopy(original)
  assert.ok(html.includes('One &lt;em&gt;two&lt;/em&gt; &amp; three.'))
  assert.equal(html.includes('<em>two</em>'), false)
  assert.deepEqual(await readWriterFile(utf(html)), original)
  assert.deepEqual(await readWriterFile(utf(JSON.stringify(original))), original)
  assert.equal(await readingCopy(await readWriterFile(utf(html))), html)
  await assert.rejects(
    readWriterFile(utf(html), (await other('elsewhere')).author),
    /different writer/,
  )
  for (const input of [
    html + ' ',
    html.slice(0, -1),
    html.replace('West Beach', 'New Beach'),
    html.replace('lang="en"', 'lang="it"'),
    html.replace('default-src', 'other'),
    html.replace('llap-author-v1', 'llap-author-v2'),
    html.replace('>eyJ', '>ABZ'),
    '<html>Other page</html>',
  ])
    await assert.rejects(readWriterFile(utf(input)))
  await assert.rejects(readWriterFile(new Uint8Array(maxReadingBytes + 1)))
})

test('the original v1 reading template stays reproducible across releases', async () => {
  const { digest, edition } = JSON.parse(
    await readFile(new URL('fixtures/reading-v1.json', import.meta.url), 'utf8'),
  )
  const html = await readingCopy(edition)
  assert.equal(createHash('sha256').update(html).digest('hex'), digest)
  assert.deepEqual(await readWriterFile(utf(html)), edition)
})

test('a reader can check an original file from the locked screen without opening saved keys', async (t) => {
  const site = await fixture(t)
  const reader = await tab(site)
  await reader.enroll('Rey')
  const { edition } = JSON.parse(
    await readFile(new URL('fixtures/reading-v1.json', import.meta.url), 'utf8'),
  )
  const file = join(site.profile, 'writer.json')
  await writeFile(file, JSON.stringify(edition))
  await reader.go('/')
  await reader.has('Welcome back')
  await reader.click('.gateMore summary')
  await reader.has('Read a writer page', '.gateMore')
  await reader.click('a[href="#read-writer"]')
  await reader.has('Read a writer page', 'dialog[open]')
  await choose(reader, file)
  await reader.has('A slow walk.', 'dialog[open]')
  await reader.closeModal()
  await reader.has('Welcome back')
  assert.equal(await reader.js('document.querySelector("[name=password]").value'), '')
  await reader.clean()
})
