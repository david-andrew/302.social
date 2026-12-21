// SPDX-License-Identifier: AGPL-3.0-only
// Consume the room service's existing hourly summaries. Never retain raw
// log lines, connection details, credentials or room identifiers.
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
function count(n) {
  if (!Number.isSafeInteger(n) || n < 1)
    throw Error('Choose a positive whole number for each capacity limit.')
  return n
}
export function capacity({ clients = 2000, rooms = 100000, percent = 70 } = {}) {
  count(clients)
  count(rooms)
  if (count(percent) > 100) throw Error('Choose a warning level of 1 to 100 percent.')
  const high = { clients: 0, open: 0, waiting: 0, kept: 0 }
  let peak = 0,
    total = 0,
    pressure = 0
  return {
    observe(line) {
      const match =
        /\b(\d{1,9}) connected, (\d{1,9}) rooms open, (\d{1,9}) waiting to join, (\d{1,9}) kept\s*$/.exec(
          line,
        )
      if (!match) return
      const values = match.slice(1).map(Number)
      total++
      for (const [i, key] of Object.keys(high).entries()) high[key] = Math.max(high[key], values[i])
      const load = Math.max(values[0] / clients, values[3] / rooms)
      peak = Math.max(peak, load)
      if (load >= percent / 100) pressure++
    },
    summary() {
      return {
        level: !total ? 'unknown' : pressure ? 'review' : 'ok',
        samples: total,
        aboveThreshold: pressure,
        peakPercent: total ? Math.round(1000 * peak) / 10 : null,
        peaks: total ? high : null,
        limits: { clients, rooms, percent },
      }
    },
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { MAX_CLIENTS = '2000', MAX_ROOMS = '100000', WARN_PERCENT = '70' } = process.env
  const service = capacity({
    clients: Number(MAX_CLIENTS),
    rooms: Number(MAX_ROOMS),
    percent: Number(WARN_PERCENT),
  })
  for await (const line of createInterface({ input: process.stdin })) service.observe(line)
  const result = service.summary()
  console.log(JSON.stringify(result, null, 2))
  process.exitCode = { ok: 0, review: 1, unknown: 2 }[result.level]
}
