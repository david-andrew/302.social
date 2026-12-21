// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, phrase, connect, transfer, scanFrom } from './flows.mjs'
import { serve } from '../server.mjs'
import { challenge } from '../docs/protocol/membership.js'
import { canon } from '../docs/protocol/events.js'

test('the camera reads another tab’s actual QR and does not sign for its owner', async (t) => {
  const site = await fixture(t)
  const a = await tab(site),
    b = await tab(site)
  await a.enroll('Avery')
  await b.enroll('Blair')
  await b.button('Link up')
  await b.packet()
  await scanFrom(a, b, '.packetCode canvas')
  await a.button('Link up')
  await a.offline()
  await a.has('Is this who you met?', 'dialog')
  await a.has('Blair', 'dialog')
  assert.equal(await a.js('document.querySelectorAll(".done").length'), 0)
  await a.snap('scan')
  await a.closeModal()
  await a.wait('videoTracks.every(t=>t.readyState==="ended")')
  await a.button('Messages')
  await a.has('No conversations yet')
  await a.clean()
})

async function saveBackup(site, a) {
  await site.call('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: site.profile,
    eventsEnabled: true,
    browserContextId: a.context,
  })
  await a.button('Account and settings')
  await a.button('Back up profile')
  await a.button('Download backup')
  await a.has('Backup requested')
  const metadata = site.events.find((e) => e.method === 'Browser.downloadWillBegin')
  const file = join(site.profile, metadata?.params?.suggestedFilename ?? 'missing')
  for (let n = 0; n < 100 && !existsSync(file); n++)
    await new Promise((resolve) => setTimeout(resolve, 25))
  return file
}
async function openFile(b, file) {
  const { root } = await b.send('DOM.getDocument')
  const { nodeId } = await b.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: 'dialog[open] input[type=file]',
  })
  await b.send('DOM.setFileInputFiles', { nodeId, files: [file] })
}
test('a backup restores network data, never exports a passkey and contains no post text', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.enroll('Mira')
  await a.button('New post')
  await a.fill('text', 'My first post is in this backup.')
  await a.button('Post')
  await a.has('My first post')
  const file = await saveBackup(site, a)
  const backup = await readFile(file, 'utf8')
  assert.ok(!backup.includes('My first post'))
  assert.ok(
    !backup.includes('passkey') && !backup.includes('signKey') && !backup.includes('boxKey'),
  )
  const b = await tab(site)
  await b.button('Start my network')
  await openFile(b, file)
  await b.has('Restore your profile', 'dialog')
  await b.fill('password', phrase)
  await b.button('Unlock')
  await b.has('My first post')
  await b.clean()
})

const relaySource = new URL('../../llap/protocol/relay.js', import.meta.url)
test(
  'optional relay, manual linking, one-time proof, poll, report and revocation',
  { skip: !existsSync(relaySource) },
  async (t) => {
    const { relay } = await import(relaySource)
    const r = await relay(':memory:')
    t.after(() => r.close())
    const site = await fixture(t, (req, res) =>
      req.url.startsWith('/v1/') ? r.handle(req, res) : serve(req, res),
    )
    const a = await tab(site),
      b = await tab(site)
    await a.enroll('Avery', site.url)
    await b.enroll('Blair', site.url)
    await a.button('Link up')
    await b.button('Link up')
    await a.js('document.querySelector(".myCodeLookup").open=true')
    await b.wait('!!document.querySelector(".myCode code")?.textContent')
    const code = await b.js('document.querySelector(".myCode code").textContent')
    await a.fill('code', code)
    await a.button('Check')
    await a.button('We’re together · Confirm')
    await b.button('Review')
    await b.has('Your turn to confirm')
    assert.equal([...r.net.edges.values()][0].size, 0)
    await b.button('We’re together · Confirm')
    await a.has('You’re linked!')
    await b.has('You’re linked!')
    await a.closeModal()
    await b.closeModal()
    const check = challenge('https://example.org')
    await b.button('Account and settings')
    await b.button('Verify for another app')
    await b.fill('request', JSON.stringify(check.request))
    await b.button('Create response')
    await b.wait('!!document.querySelector("[name=response]")')
    const proof = await b.js('JSON.parse(document.querySelector("[name=response]").value)')
    assert.equal(await b.js('document.querySelector("[name=response]").value'), canon(proof))
    const [root, peer] = r.net.people.keys()
    assert.deepEqual(await check.check(proof, r.net, root), { id: peer, hops: 1, connected: true })
    await b.closeModal()
    await a.button('Network polls')
    await a.button('New poll')
    await a.fill('question', 'Where should we meet?')
    await a.js(
      '[...document.querySelectorAll("[name=choices]")].forEach((v,i)=>v.value=["The bakery","The park","",""][i])',
    )
    await a.button('Publish poll')
    await a.has('The bakery · 0')
    await a.closeModal()
    await b.button('Network polls')
    await b.button('The bakery · 0')
    await b.has('The bakery · 1')
    await b.closeModal()
    await a.button('Messages')
    await a.button('Message')
    await a.fill('text', 'This is a private conversation.')
    await a.button('Send message')
    await a.has('This is a private conversation.', 'dialog')
    assert.ok(!JSON.stringify([...r.net.events.values()]).includes('private conversation'))
    await b.button('My network')
    await b.button('Open profile')
    await b.button('Report')
    await b.js(
      'document.querySelector("input[value=Spam]").click();document.querySelector("input[name=seen]").click()',
    )
    await b.button('Share public report')
    await b.has('Concerns to review')
    await b.button('Review together')
    await b.has('Review a concern', 'dialog')
    await b.button('Add a point')
    await b.fill('statement', 'I would like another person to check this.')
    await b.button('Publish point')
    await b.has('another person to check', 'dialog')
    await b.button('Back')
    await b.button('Review report')
    await b.button('Withdraw report')
    await b.button('Unlink or block')
    await b.button('Remove direct link')
    await a.has('Messages are unavailable.', 'dialog')
    assert.ok(!(await a.js('document.body.innerText.includes("private conversation")')))
    await a.clean()
    await b.clean()
  },
)

test('a verified stale backup stays read-only until reviewed, then continues from a contact’s newer history', async (t) => {
  const site = await fixture(t)
  const original = await tab(site),
    friend = await tab(site),
    copy = await tab(site)
  await original.enroll('Sky')
  await friend.enroll('Parker')
  await connect(original, friend)
  const file = await saveBackup(site, original)
  async function check(message) {
    await original.button('Account and settings')
    await original.button('Back up profile')
    await original.button('Check a backup file')
    await openFile(original, file)
    await original.fill('filePassword', phrase)
    await original.button('Check file')
    await original.has(message, 'dialog')
    await original.closeModal()
  }
  await check('includes the latest signed change')
  async function publish(p, text) {
    await p.button('New post')
    await p.fill('text', text)
    await p.button('Post')
    await p.has(text, 'main')
  }
  await publish(original, 'After the backup')
  await check('missing newer changes')
  await transfer(original, friend)
  await original.button('Account and settings')
  await original.button('Lock this device')
  await original.has('Welcome back')
  await copy.button('I have a profile')
  await openFile(copy, file)
  await copy.fill('password', phrase)
  await copy.button('Unlock')
  await copy.has('Finish restoring', 'dialog')
  await copy.button('Stay read-only')
  await copy.has('Backup · Read-only', 'main')
  await copy.button('New post')
  await copy.has('Finish restoring', 'dialog')
  await copy.button('Resume using this profile')
  assert.equal(await copy.js('document.querySelector("[name=retired]").validity.valid'), false)
  await copy.button('Check with a contact')
  await friend.button('Account and settings')
  await friend.button('Exchange updates')
  await copy.fill('update', await friend.packet())
  await friend.closeModal()
  await copy.button('Check and add changes')
  await copy.has('newer changes from your device', 'dialog')
  await copy.has('After the backup', 'dialog')
  await copy.size(375, 812)
  await copy.snap('recovery')
  await copy.button('Stay read-only')
  await copy.go()
  await copy.has('Welcome back')
  await copy.fill('password', phrase)
  await copy.button('Unlock')
  await copy.has('Checked with Parker', 'dialog')
  await copy.click('[name=retired]')
  await copy.button('Resume using this profile')
  await copy.has('Ready to publish')
  await copy.size(1250, 870)
  await publish(copy, 'Back up and running')
  await transfer(copy, friend)
  await friend.has('After the backup', 'main')
  await friend.has('Back up and running', 'main')
  await friend.clean()
  await copy.clean()
})

test('storage distinguishes a download, an actual backup check and newer private changes', async (t) => {
  const site = await fixture(t),
    a = await tab(site)
  await a.size(360, 800)
  await a.enroll('Sky')
  await a.button('What’s on your mind?')
  await a.fill('text', 'A note for later')
  await a.button('Post')
  await a.has('A note for later', 'main')
  const file = await saveBackup(site, a)
  await a.js(`globalThis.askCount=0;
   Object.defineProperties(navigator.storage,{
     persisted:{value:async()=>false, configurable:true},
     persist:{value:async()=>{askCount++;return false}, configurable:true}
   })`)
  const settings = async () => {
    await a.button('Account and settings')
    await a.button('Storage and backups')
  }
  const inspect = async () => {
    await a.button('Check a backup file')
    await openFile(a, file)
    await a.fill('filePassword', phrase)
    await a.button('Check file')
    await a.has('Backup checked', 'dialog')
  }
  await settings()
  await a.has('No backup check remembered', 'dialog')
  assert.equal(await a.js('document.querySelectorAll("dialog meter").length'), 2)
  await a.has('Ask browser to keep data', 'dialog')
  assert.equal(await a.js('askCount'), 0)
  await a.snap('storage-mobile')
  await a.button('Ask browser to keep data')
  await a.has('didn’t confirm persistent storage', 'dialog')
  assert.equal(await a.js('askCount'), 1)
  await inspect()
  await a.button('Remember this check')
  await a.has('Check remembered on this device', 'dialog')
  await a.closeModal()
  await a.button('Account and settings')
  await a.button('Lock this device')
  await a.has('Welcome back')
  await a.fill('password', phrase)
  await a.button('Unlock')
  await a.ready()
  await settings()
  await a.has('No changes detected here', 'dialog')
  await a.closeModal()
  await a.click('main [data-action=bookmark]')
  await a.wait(
    'document.querySelector("main [data-action=bookmark]")?.getAttribute("aria-pressed")==="true"',
  )
  await settings()
  await a.has('Your private data changed', 'dialog')
  await inspect()
  await a.has('Private data differs in saved posts', 'dialog')
  assert.equal(
    await a.js('document.querySelector("dialog").innerText.includes("Remember this check")'),
    false,
  )
  await a.closeModal()
  await a.clean()
})

test(
  'a lost receipt recovers the exact signed post once and a capacity refusal keeps the draft',
  { skip: !existsSync(relaySource) },
  async (t) => {
    const { relay } = await import(relaySource)
    const r = await relay(':memory:', { maxRecords: 2 })
    t.after(() => r.close())
    const site = await fixture(t, (req, res) =>
      req.url.startsWith('/v1/') ? r.handle(req, res) : serve(req, res),
    )
    const a = await tab(site)
    await a.enroll('Jess', site.url)
    await a.js(
      'const orig=window.fetch;window.lost=false;window.fetch=async(...args)=>{const result=await orig(...args);if(args[1]?.method==="POST"&&!window.lost){window.lost=true;await result.text();throw Error("receipt lost")}return result}',
    )
    await a.button('New post')
    await a.fill('text', 'One post reached the relay')
    await a.button('Post')
    await a.has('One post reached the relay', 'main')
    assert.equal(await a.js('window.lost'), true)
    assert.equal(r.stats().submitted, 2)
    assert.equal(r.net.events.size, 2)
    await a.button('New post')
    await a.fill('text', 'Please keep what I wrote')
    await a.button('Post')
    await a.has('relay has too little space', 'dialog')
    assert.equal(
      await a.js('document.querySelector("dialog [name=text]").value'),
      'Please keep what I wrote',
    )
    assert.equal(r.stats().capacityStops, 1)
    assert.equal(r.net.events.size, 2)
    await a.closeModal()
    await a.go('/')
    await a.fill('password', phrase)
    await a.button('Unlock')
    await a.has('One post reached the relay', 'main')
    assert.match(site.errors.shift(), /server responded with a status of 503/)
    await a.clean()
  },
)
