// SPDX-License-Identifier: AGPL-3.0-only
// Exercise an optional local copy of the real room server. No connection to
// any public infrastructure. Its room database is temporary and isolated.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { createServer, connect } from 'node:net'
import { fixture } from './browser.mjs'
import { serve } from '../server.mjs'
export const localOnly = { skip: !process.env.RENDEZVOUS_PATH }
export async function localSite(t, automatic = false) {
  const site = await fixture(t, (req, res) => {
    if (automatic && req.url === '/app/inbox-service.js')
      return res
        .writeHead(200, { 'content-type': 'text/javascript' })
        .end("export const automaticCalls=true;export const inboxURL=location.origin+'/box'")
    if (automatic && req.url === '/box') return res.writeHead(204).end()
    if (req.url === '/test')
      return res
        .writeHead(200, { 'content-type': 'text/html' })
        .end('<!doctype html><title>Real WebRTC</title>')
    return serve(req, res)
  })
  const assign = createServer().listen(0, '127.0.0.1')
  await once(assign, 'listening')
  const port = assign.address().port
  await new Promise((r) => assign.close(r))
  const proc = spawn(process.env.RENDEZVOUS_PATH, [], {
    cwd: site.profile,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      PORT: String(port),
      ROOMS: join(site.profile, 'testrooms'),
      MAX_CLIENTS: '50',
      DISPLAY: '',
      WAYLAND_DISPLAY: '',
      SDL_AUDIODRIVER: 'dummy',
    },
  })
  const sockets = new Set()
  t.after(async () => {
    for (const s of sockets) s.destroy()
    if (proc.exitCode === null && proc.signalCode === null) {
      const done = once(proc, 'exit')
      proc.kill('SIGTERM')
      await done
    }
  })
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('Could not start local room service.')), 5000)
    proc.on('error', reject)
    proc.once('exit', () => {
      clearTimeout(timeout)
      reject(Error('Room service exited.'))
    })
    proc.stdout.on('data', (data) => {
      if (data.toString().includes('rendezvous on port')) {
        clearTimeout(timeout)
        resolve()
      }
    })
  })
  site.server.on('upgrade', (req, client, head) => {
    if (req.url !== '/match') return client.destroy()
    const upstream = connect(port, '127.0.0.1')
    for (const s of [client, upstream]) {
      sockets.add(s)
      s.on('error', () => s.destroy())
      s.on('close', () => {
        sockets.delete(s)
        ;(s === client ? upstream : client).destroy()
      })
    }
    upstream.write(
      'GET / HTTP/1.1\r\n' +
        Object.entries(req.headers)
          .map(([k, v]) => k + ': ' + v)
          .join('\r\n') +
        '\r\n\r\n',
    )
    if (head.length) upstream.write(head)
    client.pipe(upstream).pipe(client)
  })
  return site
}
export const localSockets = () => {
  const native = window.WebSocket
  globalThis.testRooms = []
  window.WebSocket = class extends native {
    constructor() {
      super('ws://' + location.host + '/match')
      testRooms.push(this)
    }
    send(text) {
      if (!this.roomType) this.roomType = text.split(' ', 2).join(' ')
      globalThis.frameSizes ??= []
      globalThis.frameSizes.push(text.length)
      super.send(text)
    }
  }
  const RTC = window.RTCPeerConnection
  window.RTCPeerConnection = class extends RTC {
    constructor() {
      super({ iceServers: [] })
    }
  }
}

export async function redirectLocal(p) {
  await p.js('(' + localSockets.toString() + ')()')
  await p.send('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + localSockets.toString() + ')()',
  })
}
export async function turnOn(p, devices = false) {
  await p.button('Account and settings')
  await p.button('Calls and direct connections')
  if (devices) {
    await p.click('dialog .directOptions summary')
    await p.click('[name=devices]')
  }
  await p.click('[name=accept]')
  await p.button('Turn on direct connections')
  await p.wait('document.querySelector("dialog .notice")?.innerText.includes("On ·")', 12000)
  await p.closeModal()
}
export async function turnOff(p) {
  await p.button('Account and settings')
  await p.button('Calls and direct connections')
  await p.button('Turn off direct connections')
  await p.has('Turn on direct connections', 'dialog')
  await p.closeModal()
}
export async function connected(p, label = 'connected') {
  await p.button('Account and settings')
  await p.button('Calls and direct connections')
  await p.wait(
    'document.querySelector("dialog .liveSummary")?.textContent.includes(' +
      JSON.stringify(label) +
      ')',
    15000,
  )
  await p.closeModal()
}
