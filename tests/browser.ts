import { chromium, type Page } from 'playwright'
import { challenge } from 'llap/membership'
import { relay } from 'llap/relay'
import express from 'express'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const service = await relay(':memory:')
service.app.use(express.static('dist'))
const server = service.app.listen(0, '127.0.0.1')
await once(server, 'listening')
const here = 'http://127.0.0.1:' + (server.address() as { port: number }).port
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--mute-audio'],
})
const errors: string[] = []
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
async function page() {
  const p = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  p.setDefaultTimeout(4500)
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 230))
  })
  await p.goto(here)
  await p.getByText('Your feed', { exact: true }).waitFor()
  return p
}
async function snap(p: Page, id: string) {
  if (process.env.SNAPS) {
    await p.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((img) => img.decode()))
    })
    await p.screenshot({ path: process.env.SNAPS + '/' + id + '.png' })
  }
}
try {
  const a = await page()
  await snap(a, 'desktop')
  await a.setViewportSize({ width: 390, height: 844 })
  await snap(a, 'mobile')
  assert.equal(await a.evaluate(() => document.body.scrollWidth), 390)
  await a.setViewportSize({ width: 1366, height: 900 })
  await button(a, 'Link up').click()
  await button(a, 'Try a sample link').click()
  await button(a, 'We’re together · Confirm').click()
  await snap(a, 'link')
  await button(a, 'Simulate their confirmation').click()
  await a.getByText('You’re linked!', { exact: true }).waitFor()
  await button(a, 'Close').click()
  assert.deepEqual(errors, [])
  // Exercise a thread, rating, search, save and isolated sample reset.
  await button(a, 'Open 3 replies').click()
  await a.getByPlaceholder('Write a public reply…').fill('Can we visit by bus?')
  await button(a, 'Send').click()
  await a.getByText('Can we visit by bus?').waitFor()
  await button(a, 'Upvote').click()
  await button(a, 'Close').click()
  await button(a, 'Bookmark').click()
  await button(a, 'Saved').click()
  await a.getByText('Saved posts').waitFor()
  await a
    .getByRole('searchbox')
    .or(a.getByPlaceholder('Search people, topics, and places'))
    .fill('Oakland')
  await a.getByText('Search results').waitFor()
  assert.equal(service.net.events.size, 0)
  const pass = 'test only phrase for this browser'
  async function join(p: Page, name: string) {
    await button(p, 'Start my network').click()
    await p.getByPlaceholder('A name friends will recognize').fill(name)
    await p.getByPlaceholder('At least 12 characters').fill(pass)
    await p.getByRole('checkbox').check()
    await button(p, 'Create my network').click()
    await button(p, 'Later in Settings').click()
    await button(p, 'Link up').click()
    await p.getByText('Camera unavailable.', { exact: false }).waitFor()
    return (await p.locator('code').innerText()).replaceAll(' ', '')
  }
  const codeA = await join(a, 'Avery')
  const b = await page()
  const codeB = await join(b, 'Blair')
  assert.notEqual(codeA, codeB)
  await a.getByPlaceholder('Their code').fill(codeB)
  await button(a, 'Check').click()
  await button(a, 'We’re together · Confirm').click()
  await button(b, 'Review').click()
  await b.getByText('Your turn to confirm').waitFor()
  assert.equal([...service.net.edges.values()][0].size, 0)
  await button(b, 'We’re together · Confirm').click()
  await a.getByText('You’re linked!').waitFor()
  await b.getByText('You’re linked!').waitFor()
  await button(a, 'Close').click()
  await button(b, 'Close').click()
  const app = challenge('https://example.org')
  await button(b, 'Account and settings').click()
  await button(b, 'Verify for another app').click()
  await b.getByPlaceholder('Paste verification request').fill(JSON.stringify(app.request))
  await button(b, 'Create response').click()
  const proof = JSON.parse(await b.getByLabel('Verification response').inputValue())
  const people = [...service.net.people.keys()]
  assert.deepEqual(await app.check(proof, service.net, people[0]), {
    connected: true,
    id: people[1],
    hops: 1,
  })
  await button(b, 'Close').click()
  // Feed a real QR rendered by the other tab through a simulated video stream.
  await button(b, 'Link up').click()
  const png = await b.locator('.myCode svg').first().screenshot()
  await a.evaluate(
    async (src) => {
      const image = new Image()
      image.src = src
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 480
      const ctx = canvas.getContext('2d')!
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(15)
        let count = 0
        function draw() {
          ctx.drawImage(image, 0, 0, 480, 480)
          if (count++ < 90 && stream.active) requestAnimationFrame(draw)
        }
        draw()
        return stream
      }
    },
    'data:image/png;base64,' + png.toString('base64'),
  )
  await button(a, 'Link up').click()
  await a.getByText('Is this who you met?').waitFor()
  await button(a, 'We’re together · Confirm').click()
  await button(b, 'Review').click()
  await button(b, 'We’re together · Confirm').click()
  await a.getByText('You’re linked!').waitFor()
  await button(b, 'Close').click()
  await button(a, 'Close').click()
  await button(a, 'Network polls').click()
  await button(a, 'New poll').click()
  await a.getByPlaceholder('Your question').fill('Where should we meet?')
  await a.getByPlaceholder('Option 1').fill('The bakery')
  await a.getByPlaceholder('Option 2').fill('The park')
  await button(a, 'Publish poll').click()
  await button(a, 'The bakery · 0').waitFor()
  await button(a, 'Close').click()
  await button(b, 'Network polls').click()
  await button(b, 'The bakery · 0').click()
  await button(b, 'The bakery · 1').waitFor()
  await button(b, 'Close').click()
  await button(a, 'New post').click()
  await a.locator('textarea').fill('Hello everyone')
  await button(a, 'Post').click()
  await b.getByText('Hello everyone').waitFor()
  await button(b, 'Messages').click()
  await button(b, 'Message').click()
  await b.getByPlaceholder('Write a message…').fill('Test private message')
  await button(b, 'Send message').click()
  await button(a, 'Messages').click()
  await button(a, 'Message').click()
  await a.getByText('Test private message').waitFor()
  assert.equal(
    JSON.stringify([...service.net.events.values()]).includes('Test private message'),
    false,
  )
  await button(b, 'Close').click()
  await button(b, 'My network').click()
  await button(b, 'Open profile').click()
  await button(b, 'Report').click()
  await b.getByLabel('Spam', { exact: true }).check()
  await button(b, 'Share public report').click()
  await b.getByText('Concerns to review').waitFor()
  await button(b, 'Review report').click()
  await button(b, 'Withdraw report').click()
  await button(b, 'Unlink or block').click()
  await button(b, 'Remove direct link').click()
  await a.getByText('You’re no longer connected. Messages are unavailable.').waitFor()
  await a.reload()
  await a.getByPlaceholder('Your passphrase').fill(pass)
  await button(a, 'Unlock').click()
  await a.getByText('Hello everyone').waitFor()
  await button(a, 'Account and settings').click()
  await button(a, 'Back up profile').click()
  const [download] = await Promise.all([
    a.waitForEvent('download'),
    button(a, 'Download backup').click(),
  ])
  const other = await page()
  await button(other, 'Start my network').click()
  await other.locator('input[type=file]').setInputFiles(await download.path())
  await other.getByPlaceholder('Your passphrase').fill(pass)
  await button(other, 'Unlock').click()
  await other.getByText('Hello everyone').waitFor()
  await other.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  assert.match(
    await (await other.request.get(here + '/protocol/protocol.md')).text(),
    /Local Link Attestation Protocol/,
  )
  assert.deepEqual(errors, [])
  console.log('Browser checks passed.')
} finally {
  await browser.close()
  service.close()
  server.close()
}
