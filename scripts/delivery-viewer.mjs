// SPDX-License-Identifier: AGPL-3.0-only
// A separate key for each troubleshooting invitation. Never import a profile,
// persist plaintext, or put a decryption key into a link or command argument.
import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises'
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
  reportBytes,
  reportText,
  validViewer,
} from '../docs/app/delivery-report.js'
import { productionInbox } from '../docs/app/inbox-service.js'

export async function createViewer(ongoing = false) {
  const keys = await crypto.subtle.generateKey('X25519', true, ['deriveBits'])
  const box = encode(new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)))
  const boxKey = encode(new Uint8Array(await crypto.subtle.exportKey('pkcs8', keys.privateKey)))
  return { viewer: { box, until: ongoing ? 0 : Date.now() + reportLifetime - 600000 }, boxKey }
}
async function fetchPacket(key, url = productionInbox, origin = 'https://302.social') {
  if (!validViewer(key.viewer)) throw Error('This viewer expired. Create a new one.')
  const response = await fetch(url, {
    headers: { Origin: origin, Authorization: 'Bearer ' + (await helpAddress(key.viewer)) },
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
  if (response.status === 204) return
  if (response.status !== 200) throw Error('Report service returned HTTP ' + response.status)
  const bytes = await readBounded(response.body, reportBytes)
  return { bytes, report: await readReport(key, bytes) }
}

export async function fetchReport(key, url, origin) {
  return (await fetchPacket(key, url, origin))?.report
}

const week = 7 * 86400000
async function archive(dir) {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const names = (await readdir(dir))
    .filter((n) => /^\d{13}\.box$/.test(n))
    .sort()
    .reverse()
  const keep = []
  for (const name of names) {
    if (keep.length >= 128 || Number(name.slice(0, 13)) < Date.now() - week)
      await unlink(join(dir, name))
    else keep.push(name)
  }
  return keep
}

// Only store the original, validated ciphertext. The timestamp deduplicates
// repeated reads. Prune even when the mailbox is empty or unreachable.
export async function collect(key, dir, url, origin) {
  const names = await archive(dir)
  const packet = await fetchPacket(key, url, origin)
  if (!packet) return
  const { at } = packet.report
  const name = at + '.box'
  if (at < Date.now() - week || at > Date.now() + 300000 || names.includes(name)) return
  await writeFile(join(dir, name), packet.bytes, { flag: 'wx', mode: 0o600 })
  if (names.length >= 128) await archive(dir)
}

export async function viewerWords(viewer) {
  const list = wordList(
    await readFile(new URL('../docs/words/english.txt', import.meta.url), 'utf8'),
  )
  return displayWords(await helpCode(viewer), list)
}
async function run() {
  const [command, name] = process.argv.slice(2)
  if (
    !['new', 'ongoing', 'link', 'read', 'collect', 'history'].includes(command) ||
    !/^[a-z0-9-]{1,32}$/.test(name ?? '')
  )
    throw Error(
      'Use node scripts/delivery-viewer.mjs new|ongoing|link|read|collect|history device-name',
    )
  const dir = join(homedir(), '.local', 'state', '302.social', 'delivery')
  const path = join(dir, name + '.json')
  if (command === 'new' || command === 'ongoing') {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await writeFile(path, JSON.stringify(await createViewer(command === 'ongoing')), {
      flag: 'wx',
      mode: 0o600,
    })
  }
  const key = JSON.parse(await readFile(path, 'utf8'))
  const { viewer } = key
  if (!validViewer(viewer)) throw Error('Viewer expired. Create a fresh one.')
  const folder = join(dir, name)
  if (command === 'collect') return collect(key, folder)
  if (command === 'history') {
    for (const file of (await archive(folder)).reverse()) {
      console.log(reportText(await readReport(key, await readFile(join(folder, file)))))
    }
    return
  }
  if (command !== 'read') {
    console.log('https://302.social/' + helpPrefix + viewer.box + '.' + viewer.until)
    console.log(
      'Compare',
      (await viewerWords(viewer)).join(' '),
      viewer.until ? '· expires ' + new Date(viewer.until).toISOString() : '· until stopped',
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
