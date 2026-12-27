// SPDX-License-Identifier: AGPL-3.0-only
// A test-only site configuration with its own loopback inbox. The public
// inbox and the room service are never contacted.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fixture } from './browser.mjs'
import { serve } from '../server.mjs'

const script = fileURLToPath(new URL('../sync/inbox.py', import.meta.url))
export async function inboxSite(t) {
  const html = await readFile(new URL('../docs/index.html', import.meta.url), 'utf8')
  let host
  const site = await fixture(t, (req, res) => {
    if (req.url === '/app/inbox-service.js')
      return res
        .writeHead(200, { 'Content-Type': 'text/javascript' })
        .end(
          'export const automaticCalls=false;export const inboxURL=location.search==="?legacy"?"":' +
            JSON.stringify(host + '/302-sync/v1/box'),
        )
    if (['/', '/index.html', '/?legacy'].includes(req.url))
      return res
        .writeHead(200, { 'Content-Type': 'text/html' })
        .end(html.replace('connect-src ', 'connect-src ' + host + ' '))
    return serve(req, res)
  })
  const directory = join(site.profile, 'inbox')
  const child = spawn(
    'python3',
    ['-IB', script, '--port', '0', '--origin', site.url, '--directory', directory],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, 'exit')
    child.kill('SIGTERM')
    await done
  })
  const [line] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(6000) })
  host = 'http://127.0.0.1:' + line.toString().match(/port (\d+)/)[1]
  async function files() {
    const names = (await readdir(directory)).filter((name) => name.startsWith('box-'))
    return Promise.all(names.map((name) => readFile(join(directory, name))))
  }
  return { site, files, endpoint: host + '/302-sync/v1/box' }
}
