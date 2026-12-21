// SPDX-License-Identifier: AGPL-3.0-only
// Optional loopback host for development and browser tests. Pages serves docs/ directly.
import { createServer } from 'node:http'
import { readFile, realpath } from 'node:fs/promises'
import { resolve, sep, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const docs = fileURLToPath(new URL('./docs/', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml',
}

export async function serve(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Cache-Control', 'no-cache')
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const file = resolve(docs, '.' + path + (path.endsWith('/') ? 'index.html' : ''))
    const mime = types[extname(file)]
    if (
      mime &&
      file.startsWith(docs) &&
      (await realpath(file)).startsWith((await realpath(docs)) + sep)
    ) {
      const data = await readFile(file)
      return res.writeHead(200, { 'Content-Type': mime, 'Content-Length': data.length }).end(data)
    }
  } catch {
    // Avoid exposing local paths.
  }
  res.writeHead(404).end('Page not found.')
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3020)
  let route = serve
  if (process.argv.includes('--relay')) {
    const { relay, reportCapacity } = await import('../llap/protocol/relay.js')
    const { relaySettings } = await import('../llap/protocol/capacity.js')
    const { mkdir } = await import('node:fs/promises')
    await mkdir('data', { recursive: true })
    const local = await relay(process.env.DB || 'data/relay.sqlite', relaySettings(process.env))
    reportCapacity(local, process.env.REPORT_SECONDS)
    route = (req, res) => (req.url.startsWith('/v1/') ? local.handle(req, res) : serve(req, res))
  }
  createServer(route).listen(port, '127.0.0.1', () =>
    console.log('302.social listening at http://127.0.0.1:' + port),
  )
}
