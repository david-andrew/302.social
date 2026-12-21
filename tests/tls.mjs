// SPDX-License-Identifier: AGPL-3.0-only
import { createServer } from 'node:https'
import { X509Certificate, createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fixture } from './browser.mjs'
import { serve } from '../server.mjs'

export const localTLS = async (t, pages = serve) => {
  // Temporary loopback certificate. Only this exact public key is accepted
  // by this isolated browser. No changes to the machine's trust settings.
  const dir = await mkdtemp(join(tmpdir(), '302-tls-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const certfile = join(dir, 'test.crt'),
    keyfile = join(dir, 'test.key')
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      keyfile,
      '-out',
      certfile,
    ],
    { stdio: 'ignore' },
  )
  const cert = await readFile(certfile),
    key = await readFile(keyfile)
  const spki = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })
  const pin = createHash('sha256').update(spki).digest('base64')
  async function instance(handle) {
    const s = createServer({ cert, key }, handle).listen(0, '127.0.0.1')
    await once(s, 'listening')
    t.after(() => {
      s.closeAllConnections()
      s.close()
    })
    return 'https://127.0.0.1:' + s.address().port
  }
  const provider = await instance(pages)
  return {
    instance,
    certfile,
    provider,
    site: await fixture(t, serve, ['--ignore-certificate-errors-spki-list=' + pin]),
  }
}
