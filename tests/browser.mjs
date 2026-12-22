// SPDX-License-Identifier: AGPL-3.0-only
// Small browser fixture using Chromium's built-in test protocol. No packages, display or audio.
import { spawn } from 'node:child_process'
import { once, EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { serve } from '../server.mjs'

export async function fixture(t, handler = serve, flags = [], timeoutMs = 12000) {
  const server = createServer(handler).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  const profile = await mkdtemp(join(tmpdir(), '302-test-'))
  const chrome = spawn(
    process.env.CHROMIUM_PATH || 'chromium',
    [
      '--headless',
      '--remote-debugging-pipe',
      '--user-data-dir=' + profile,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--mute-audio',
      ...flags,
      'about:blank',
    ],
    {
      stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
      env: { ...process.env, DISPLAY: '', WAYLAND_DISPLAY: '', SDL_AUDIODRIVER: 'dummy' },
    },
  )
  let logs = '',
    buffer = '',
    serial = 0
  const pending = new Map()
  const events = []
  const downloads = new EventEmitter()
  const errors = []
  chrome.stderr.on('data', (chunk) => {
    logs = (logs + chunk).slice(-2000)
  })
  chrome.stdio[4].setEncoding('utf8').on('data', (part) => {
    buffer += part
    for (;;) {
      const at = buffer.indexOf('\0')
      if (at < 0) return
      const data = JSON.parse(buffer.slice(0, at))
      buffer = buffer.slice(at + 1)
      if (!data.id) {
        if (data.method === 'Runtime.exceptionThrown') {
          const err = data.params.exceptionDetails
          errors.push(err.exception?.description || err.text)
        }
        if (data.method === 'Log.entryAdded' && data.params.entry.level === 'error')
          errors.push(data.params.entry.text)
        if (['Browser.downloadProgress', 'Browser.downloadWillBegin'].includes(data.method)) {
          events.push(data)
          downloads.emit('update')
        }
        continue
      }
      const callback = pending.get(data.id)
      pending.delete(data.id)
      callback?.(data)
    }
  })
  const call = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      if (chrome.exitCode !== null) return reject(Error('Chromium stopped. ' + logs))
      const id = ++serial
      const timer = setTimeout(
        () => reject(Error('Timed out in ' + method + ' ' + logs)),
        timeoutMs,
      )
      pending.set(id, ({ result, error }) => {
        clearTimeout(timer)
        if (error) reject(Error(method + ' ' + error.message))
        else resolve(result)
      })
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
    })
  chrome.once('exit', () => {
    for (const resolve of pending.values()) resolve({ error: { message: logs } })
  })
  t.after(async () => {
    if (chrome.pid && chrome.exitCode === null) {
      const exit = once(chrome, 'exit')
      await call('Browser.close').catch(() => chrome.kill('SIGTERM'))
      if (chrome.exitCode === null) await exit
    }
    server.closeAllConnections()
    server.close()
    await rm(profile, { force: true, recursive: true, maxRetries: 3 })
  })
  await once(chrome, 'spawn')
  async function page({
    scripts = true,
    width = 1440,
    height = 1000,
    path = '/',
    context,
    target,
  } = {}) {
    const browserContextId = context || (await call('Target.createBrowserContext')).browserContextId
    const { targetId } =
      target ?? (await call('Target.createTarget', { url: 'about:blank', browserContextId }))
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true })
    const send = (method, params) => call(method, params, sessionId)
    const size = (width, height) =>
      send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      })
    const js = async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      })
      if (exceptionDetails)
        throw Error(exceptionDetails.exception?.description || exceptionDetails.text)
      return result.value
    }
    const wait = async (expression, timeout = 6000) => {
      const start = Date.now()
      do {
        // An expected reload (for example locking a tab) can replace the
        // document between two observations. Only repeat the wait predicate.
        const value = await js(expression).catch((error) => {
          if (error.message === 'Runtime.evaluate Inspected target navigated or closed')
            return false
          throw error
        })
        if (value) return value
        await delay(45)
      } while (Date.now() - start < timeout)
      throw Error(
        'Timed out waiting for ' +
          expression +
          '\n' +
          errors.join('\n') +
          '\n' +
          (await js('document.body.innerText')).slice(0, 900),
      )
    }
    const go = async (path = '/') => {
      const done = new URL(path, url).href
      const result = await send('Page.navigate', { url: done })
      if (result.errorText) throw Error(result.errorText)
      await wait('location.href===' + JSON.stringify(done) + ' && document.readyState==="complete"')
    }
    const snap = async (name) => {
      if (!process.env.SNAPS) return
      await js('document.fonts.ready.then(()=>true)')
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(join(process.env.SNAPS, name + '.png'), Buffer.from(data, 'base64'))
    }
    const click = async (selector) => {
      // For a wrapped inline link the middle of its bounding box can be a gap.
      const { x, y } = await wait(
        `(()=>{
          const el = document.querySelector(${JSON.stringify(selector)})
          if (!el || el.disabled) return false
          el.scrollIntoView({block:"center",behavior:"instant"})
          const r = [...el.getClientRects()].find(part => part.width && part.height)
          return r && {x:r.x+r.width/2, y:r.y+r.height/2}
        })()`,
      )
      for (const type of ['mousePressed', 'mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
    }
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Log.enable')
    await size(width, height)
    if (!scripts) await send('Emulation.setScriptExecutionDisabled', { value: true })
    if (path) await go(path)
    return {
      js,
      wait,
      click,
      send,
      go,
      size,
      snap,
      context: browserContextId,
      close: () => call('Target.closeTarget', { targetId }),
    }
  }
  // Large files can appear on disk before the final byte is there.
  async function download(since) {
    const signal = AbortSignal.timeout(10000)
    for (;;) {
      const recent = events.slice(since)
      const meta = recent.find((e) => e.method === 'Browser.downloadWillBegin')?.params
      if (meta) {
        const end = recent.find(
          (e) =>
            e.method === 'Browser.downloadProgress' &&
            e.params.guid === meta.guid &&
            e.params.state !== 'inProgress',
        )?.params
        if (end?.state === 'completed') return { ...meta, ...end }
        if (end) throw Error('The browser cancelled a download.')
      }
      await once(downloads, 'update', { signal })
    }
  }
  return { page, call, url, events, profile, errors, server, download }
}
