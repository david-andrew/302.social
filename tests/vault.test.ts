import { test } from 'node:test'
import assert from 'node:assert/strict'
import { identity } from 'llap/events'
import { protect, unlock } from '../src/vault.ts'
test('encrypted backup round-trips keys and rejects a wrong passphrase', async () => {
  const me = await identity()
  const v = await protect(me, 'four words in a phrase')
  const file = JSON.stringify(v)
  assert.ok(!file.includes(me.signKey) && !file.includes(me.boxKey))
  await assert.rejects(unlock(v, 'the wrong phrase'))
  assert.deepEqual(await unlock(JSON.parse(file), 'four words in a phrase'), me)
})
