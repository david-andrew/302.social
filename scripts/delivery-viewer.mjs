// SPDX-License-Identifier: AGPL-3.0-only
// A separate key for each troubleshooting invitation. Never import a profile,
// persist a report, or put a decryption key into a link or command argument.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { displayWords, wordList } from '../docs/protocol/words.js'
import { encode } from '../docs/protocol/events.js'
import { readBounded } from '../docs/protocol/codec.js'
import {
  helpAddress,
  helpCode,
  helpPrefix,
  readReport,
  reportLifetime,
  reportText,
  validViewer,
} from '../docs/app/delivery-report.js'
import { productionInbox } from '../docs/app/inbox-service.js'

export async function createViewer() {
  const keys = await crypto.subtle.generateKey('X25519', true, ['deriveBits'])
  const box = encode(new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)))
  const boxKey = encode(new Uint8Array(await crypto.subtle.exportKey('pkcs8', keys.privateKey)))
  return { viewer: { box, until: Date.now() + reportLifetime - 600000 }, boxKey }
}
export async function fetchReport(key, url = productionInbox, origin = 'https://302.social') {
  if (!validViewer(key.viewer)) throw Error('This viewer expired. Create a new one.')
  const response = await fetch(url, {
    headers: { Origin: origin, Authorization: 'Bearer ' + (await helpAddress(key.viewer)) },
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
  if (response.status === 204) return
  if (response.status !== 200) throw Error('Report service returned HTTP ' + response.status)
  return readReport(key, await readBounded(response.body, 8192))
}

export async function viewerWords(viewer) {
  const list = wordList(
    await readFile(new URL('../docs/words/english.txt', import.meta.url), 'utf8'),
  )
  return displayWords(await helpCode(viewer), list)
}
async function run() {
  const [command, name] = process.argv.slice(2)
  if (!['new', 'link', 'read'].includes(command) || !/^[a-z0-9-]{1,32}$/.test(name ?? ''))
    throw Error('Use node scripts/delivery-viewer.mjs new|link|read device-name')
  const dir = join(homedir(), '.local', 'state', '302.social', 'delivery')
  const path = join(dir, name + '.json')
  if (command === 'new') {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await writeFile(path, JSON.stringify(await createViewer()), { flag: 'wx', mode: 0o600 })
  }
  const key = JSON.parse(await readFile(path, 'utf8'))
  const { viewer } = key
  if (!validViewer(viewer)) throw Error('Viewer expired. Create a fresh one.')
  if (command !== 'read') {
    console.log('https://302.social/' + helpPrefix + viewer.box + '.' + viewer.until)
    console.log(
      'Compare',
      (await viewerWords(viewer)).join(' '),
      '· expires',
      new Date(viewer.until).toISOString(),
    )
    return
  }
  const report = await fetchReport(key)
  console.log(report ? reportText(report) : 'No delivery report in this box.')
}
if (import.meta.main)
  run().catch((error) => {
    console.error(
      error.code === 'EEXIST' ? 'Viewer exists. Use link to show the invitation.' : error.message,
    )
    process.exitCode = 1
  })
