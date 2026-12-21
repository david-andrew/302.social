// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { serve } from '../server.mjs'
import { fixture } from './browser.mjs'
import { tab } from './flows.mjs'
// Illustrative daily totals across one group, one device per profile.
// Measure real signed records made from test photos and a text screenshot.
// No connection to a service and no estimate of actual human behavior.
async function simulate() {
  const { identity } = await import('/protocol/events.js')
  const { Network, wireOf } = await import('/protocol/network.js')
  const { prepareMail, prepareFileMail } = await import('/protocol/mail.js')
  const { privatePhoto } = await import('/app/capture.js')
  const cases = []
  for (let i of [4, 6, 8, 11])
    cases.push(await privatePhoto(await (await fetch('/fixture/scene' + i + '.jpg')).blob()))
  const c = document.createElement('canvas')
  c.width = 1080
  c.height = 1350
  const ctx = c.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.font = '32px sans-serif'
  for (let i = 0; i < 19; i++) {
    ctx.fillStyle = i % 3 === 0 ? '#5338bb' : '#334'
    ctx.fillText('The web, a place for the people you know. ' + i, 32, 72 + i * 60)
  }
  cases.push(await privatePhoto(await new Promise((resolve) => c.toBlob(resolve))))
  const keys = await Promise.all(Array.from({ length: 8 }, () => identity()))
  const net = new Network()
  const add = async (key, body) =>
    new TextEncoder().encode(
      JSON.stringify(wireOf(await net.ingest(await net.make(key, body), true))),
    ).length
  const results = []
  for (const [index, key] of keys.entries()) {
    await add(key, { type: 'profile', name: 'Friend ' + index, bio: '', box: key.box })
    if (index) {
      const epoch = net.epoch(key.id, keys[0].id)
      await add(key, { type: 'meet', to: keys[0].id, epoch })
      await add(keys[0], { type: 'meet', to: key.id, epoch })
    }
    if ([2, 5, 7].includes(index)) {
      const group = keys.slice(0, index + 1).map((k) => k.id)
      const send = async (data) =>
        add(
          key,
          await prepareMail(net, key, group, { mode: 'message', group: 'Tech friends', ...data }),
        )
      const stats = {
        members: group.length,
        short: await send({ text: 'Yep!' }),
        news: await send({
          text: 'Check this out. https://example.org/2026/12/interesting-science?tech=medical&inventions=2#abstract',
        }),
        pics: [],
        references: [],
        files: [],
      }
      for (const media of cases) {
        const content = { ...media, alt: 'A screenshot from a friend', text: 'What do you think?' }
        stats.pics.push(await send(content))
        const { body, upload } = await prepareFileMail(
          net,
          key,
          group,
          { ...content, group: 'Tech friends' },
          undefined,
          'https://group.example',
          90,
        )
        stats.references.push(await add(key, body))
        stats.files.push(Math.floor((upload.cipher.length * 3) / 4))
      }
      const mean = (values) => values.reduce((a, b) => a + b) / values.length
      const week = (bytes) => 7 * (stats.short * 30 + stats.news * 10 + bytes * 3)
      stats.week = week(mean(stats.pics))
      stats.storedWeek = week(mean(stats.references))
      results.push({
        members: group.length,
        inline: stats.week,
        separate: stats.storedWeek,
        files: mean(stats.files) * 90 * 3,
      })
    }
  }
  return results
}

test('a daily mix of 30 short messages, 10 links and 3 photos fits the suggested pilot budgets', async (t) => {
  const site = await fixture(t, async (req, res) => {
    if (!/^\/fixture\/scene(?:4|6|8|11)\.jpg$/.test(req.url)) return serve(req, res)
    const photo = new URL('./fixtures/photos/' + req.url.split('/').pop(), import.meta.url)
    res.writeHead(200, { 'content-type': 'image/jpeg' })
    res.end(await readFile(photo))
  })
  const p = await tab(site)
  const sizes = await p.js('(' + simulate.toString() + ')()')
  assert.deepEqual(
    sizes.map((row) => row.members),
    [3, 6, 8],
  )
  for (const { members, inline, separate, files } of sizes) {
    const mib = (n) => (n / 1048576).toFixed(2) + ' MiB'
    t.diagnostic(
      members +
        ' people · history per week with photos ' +
        mib(inline) +
        ' · with references ' +
        mib(separate) +
        ' · separate files over 90 days ' +
        mib(files),
    )
    assert.ok(separate < inline)
    assert.ok((separate * 180) / 7 < 19 * 1048576)
    assert.ok(files < 64 * 1048576)
  }
  await p.clean()
})
