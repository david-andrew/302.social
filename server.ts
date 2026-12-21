import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { relay } from 'llap/relay'
import express from 'express'
if (import.meta.main) {
  mkdirSync('data', { recursive: true })
  const dev = process.argv.includes('--dev')
  const instance = await relay(process.env.DB ?? resolve('data/relay.sqlite'), dev)
  if (dev) {
    const vite = await import('vite')
    instance.app.use(
      (await vite.createServer({ server: { middlewareMode: true, hmr: false } })).middlewares,
    )
  } else instance.app.use(express.static('dist'))
  const port = Number(process.env.PORT ?? 3020),
    host = process.env.HOST ?? '127.0.0.1'
  instance.app.listen(port, host, () =>
    console.log('302.social listening at http://' + host + ':' + port),
  )
  const peers = process.env.PEERS?.split(',').filter(Boolean) ?? []
  async function repeat() {
    for (const base of peers)
      try {
        await instance.pull(base)
      } catch (err) {
        console.error('Peer sync paused for', base, err)
      }
    setTimeout(repeat, 15000).unref()
  }
  if (peers.length) void repeat()
}
