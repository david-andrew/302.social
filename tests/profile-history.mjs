// SPDX-License-Identifier: AGPL-3.0-only

// Standalone local exercise. Run with node --test tests/profile-history.mjs.
// The regular test suite uses smaller fixtures and never asserts timings.
import test from 'node:test'
import assert from 'node:assert/strict'
import { hostname } from 'node:os'
import { fixture } from './browser.mjs'

async function practice(days, total) {
  const { Session } = await import('/app/session.js')
  const { identity } = await import('/protocol/events.js')
  const { prepareMail, roster } = await import('/protocol/mail.js')
  const { blankDraft, savedDraft, activeThreads } = await import('/app/conversations.js')
  const { stored } = await import('/app/store.js')
  const { usage } = await import('/app/storage.js')
  const password = 'local exercise only ' + crypto.randomUUID()
  const s = await Session.create('Friend 0', password)
  const keys = [s.me, ...(await Promise.all(Array.from({ length: total - 1 }, () => identity())))]
  const members = roster(keys.map((k) => k.id))
  const key = members.join('.')
  const n = s.net.copy()
  const add = async (who, body) => n.ingest(await n.make(who, body), true)
  for (const [i, who] of keys.entries()) {
    if (i === 0) continue
    await add(who, { type: 'profile', name: 'Friend ' + i, bio: '', box: who.box })
    const epoch = n.epoch(who.id, s.me.id)
    await add(who, { type: 'meet', to: s.me.id, epoch })
    await add(s.me, { type: 'meet', to: who.id, epoch })
  }
  const message = (text) => ({ mode: 'message', text, group: 'Weekend' })
  for (let i = 0; i < days * 43; i++) {
    const who = keys[i % keys.length]
    const content =
      i % 4 === 0 ? 'https://example.org/reading/' + i : 'A short update for everyone ' + i
    await add(who, await prepareMail(n, who, members, message(content)))
  }
  await s.persist(n)
  const bytes = usage(s).bytes
  const timing = {}
  async function time(label, fn, times = 5) {
    const values = []
    for (let i = 0; i < times; i++) {
      const at = performance.now()
      await fn(i)
      values.push(performance.now() - at)
    }
    timing[label] =
      Math.round(10 * values.sort((a, b) => a - b)[Math.floor(values.length / 2)]) / 10
  }
  await time('readMs', () => s.readDevice())
  await time('inboxMs', () => activeThreads(s))
  await time('draftMs', (i) =>
    savedDraft(s, key, { ...blankDraft('Weekend'), text: 'Our next trip ' + i }),
  )
  await time('sendMs', (i) => s.mail(members, message('One more thing ' + i)))
  const tip = s.net.tip
  const count = s.net.events.size
  s.close()
  let again
  await time(
    'unlockMs',
    async () => {
      again = await Session.resume(await stored(), password)
    },
    1,
  )
  const last = activeThreads(again).get(key).latest
  const result = {
    days,
    total,
    count,
    bytes,
    ...timing,
    replayed: again.net.tip === tip,
    draft: again.prefs.drafts.get(key)?.text,
    latest: (await again.openMessage(last)).text,
  }
  again.close()
  return result
}
test(
  'exercise saved edits, delivery and a fresh unlock with a filled group history',
  { timeout: 600000 },
  async (t) => {
    const days = Number(process.env.HISTORY_DAYS ?? 30)
    const total = Number(process.env.PROFILES ?? 6)
    assert.ok(Number.isSafeInteger(days) && days >= 1 && days <= 180)
    assert.ok(Number.isSafeInteger(total) && total >= 3 && total <= 8)
    const site = await fixture(t, undefined, [], 540000)
    const page = await site.page({ width: 375, height: 812 })
    const report = await page.js('(' + practice.toString() + ')(' + days + ',' + total + ')')
    t.diagnostic(JSON.stringify({ host: hostname(), ...report }))
    assert.equal(report.replayed, true)
    assert.equal(report.draft, 'Our next trip 4')
    assert.equal(report.latest, 'One more thing 4')
    assert.deepEqual(site.errors, [])
  },
)
