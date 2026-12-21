// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { capacity } from '../scripts/capacity.mjs'
test('monitor separates missing samples, connection pressure and room pressure without copying log content', () => {
  const monitor = capacity()
  monitor.observe('unrelated private log entry')
  assert.equal(monitor.summary().level, 'unknown')
  monitor.observe('journal prefix   42 connected, 4 rooms open, 1 waiting to join, 501 kept')
  assert.equal(monitor.summary().level, 'ok')
  monitor.observe('1400 connected, 3 rooms open, 20 waiting to join, 4500 kept')
  monitor.observe('6 connected, 1 rooms open, 0 waiting to join, 85000 kept')
  const result = monitor.summary()
  assert.equal(result.level, 'review')
  assert.equal(result.samples, 3)
  assert.equal(result.aboveThreshold, 2)
  assert.equal(result.peakPercent, 85)
  assert.deepEqual(result.peaks, { clients: 1400, open: 4, waiting: 20, kept: 85000 })
  assert.ok(!JSON.stringify(result).includes('journal'))
  assert.throws(() => capacity({ clients: 0 }))
})
