// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
export const phrase = 'this phrase belongs to a throwaway test'
const q = JSON.stringify
export async function tab(site, { startPath = '/', ...options } = {}) {
  const page = await site.page({ path: null, ...options })
  const { js, wait } = page
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    // Tests of offline/manual actions can open Link up without ever using
    // public infrastructure. The WebRTC suites route sockets to loopback.
    source: `navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException("No test device","NotFoundError")}
      window.WebSocket = class extends WebSocket {
        constructor(url, ...args) {
          if (!['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname))
            return {readyState:0,close(){}}
          super(url, ...args)
        }
      }`,
  })
  await page.go(startPath)
  const has = (text, scope = 'body') =>
    wait('document.querySelector(' + q(scope) + ')?.innerText.includes(' + q(text) + ')')
  const button = async (name) => {
    // Use the visible section heading when a choice sits in a folded
    // Settings section. The action itself must still be visible and enabled.
    await js(`(() => {
      const menu = document.querySelector('dialog[open] .settingsMenu')
      if (!menu) return
      const choice = [...menu.querySelectorAll('button')].find(b => b.textContent.trim()===${q(name)})
      choice?.closest('.settingsMore:not([open])')?.querySelector('summary').click()
    })()`)
    const query =
      '[...document.querySelectorAll(document.querySelector("dialog[open]")?"dialog[open] button":"button")].find(b=>!b.disabled && b.checkVisibility() && (b.getAttribute("aria-label") === ' +
      q(name) +
      '||b.textContent.trim()===' +
      q(name) +
      '))'
    await wait('!!(' + query + ')')
    await js('(' + query + ').click()')
  }
  const fill = async (name, value) => {
    const selector = '[name="' + name + '"]'
    const field =
      '(document.querySelector("dialog[open]")||document).querySelector(' + q(selector) + ')'
    await wait('!!' + field)
    await js(
      '(()=>{const el=' +
        field +
        ';el.value=' +
        q(value) +
        ';el.dispatchEvent(new Event("input",{bubbles:true}))})()',
    )
  }
  const enroll = async (name, relay = '') => {
    await button('Create a profile')
    await fill('name', name)
    await fill('password', phrase)
    if (relay) {
      await js('document.querySelector(".localSetup").open=true')
      await fill('relay', relay)
      await js('document.querySelector("[name=publish]").click()')
    }
    await js('document.querySelector("[name=consent]").click()')
    await button('Create profile')
    await button('Later in Settings')
    await wait('!document.querySelector("dialog[open]")')
  }
  const offline = async () => {
    if (await js('!!document.querySelector("dialog[open] .meetingOptions:not([open])")'))
      await page.click('dialog[open] .meetingOptions > summary')
    if (await js('!!document.querySelector("dialog[open] .meetOffline:not([open])")')) {
      await page.click('dialog[open] .meetOffline summary')
      await has('immediately shares all public history', 'dialog .meetOffline')
    }
    if (
      await js('document.querySelector("dialog[open]")?.innerText.includes("Use offline exchange")')
    )
      await button('Use offline exchange')
  }
  const packet = async () => {
    await offline()
    await wait('!!document.querySelector("dialog [name=mine]")?.value')
    return js('document.querySelector("dialog [name=mine]").value')
  }
  const accept = async (update) => {
    await offline()
    await wait('!!document.querySelector("dialog details.localSetup")')
    await js('document.querySelector("dialog details.localSetup").open=true')
    await fill('theirs', update)
    await button('Open pasted update')
  }
  const ready = () => wait('document.querySelector("main h1")?.textContent==="Your feed"')
  const closeModal = async () => {
    await button('Close')
    await wait('!document.querySelector("dialog[open]")')
  }
  const clean = async () => {
    assert.deepEqual(site.errors, [])
    assert.equal(await js('document.querySelector(".toast.problem")?.textContent||""'), '')
  }
  return { ...page, has, button, fill, enroll, offline, packet, accept, ready, closeModal, clean }
}
export async function connect(a, b) {
  await a.button('Link up')
  await b.button('Link up')
  await b.accept(await a.packet())
  await b.button('We’re together · Confirm')
  await b.has('Waiting for', 'dialog')
  await a.accept(await b.packet())
  await a.has('Your turn to confirm', 'dialog')
  await a.button('We’re together · Confirm')
  await a.has('Check both screens', 'dialog h2')
  await b.accept(await a.packet())
  await b.has('You’re linked!', 'dialog h2')
  await a.button('Both screens are ready')
  await a.has('You’re linked!', 'dialog h2')
  await a.closeModal()
  await b.closeModal()
}
export async function transfer(a, b) {
  for (const p of [a, b]) {
    await p.button('Account and settings')
    await p.button('Exchange updates')
  }
  await b.accept(await a.packet())
  await b.has('Added', 'dialog')
  await a.closeModal()
  await b.closeModal()
}

// Supply the QR drawn by another browser as camera frames.
export async function scanFrom(a, b, selector) {
  const image = b
    ? await b.js('document.querySelector(' + q(selector) + ').toDataURL()')
    : await a.js('document.createElement("canvas").toDataURL()')
  await a.js('globalThis.imageURL=' + JSON.stringify(image))
  await a.js(
    '(' +
      function () {
        navigator.mediaDevices.getUserMedia = async () => {
          const image = new Image()
          image.src = globalThis.imageURL
          await image.decode()
          globalThis.changeFrame = async (url) => {
            globalThis.imageURL = url
            image.src = url
            await image.decode()
          }
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 810
          const ctx = canvas.getContext('2d')
          ctx.imageSmoothingEnabled = false
          const stream = canvas.captureStream(10)
          globalThis.videoTracks ??= []
          globalThis.videoTracks.push(...stream.getTracks())
          function draw() {
            if (image.naturalWidth && image.complete) ctx.drawImage(image, 0, 0, 810, 810)
            if (stream.active) requestAnimationFrame(draw)
          }
          draw()
          return stream
        }
      }.toString() +
      ')()',
  )
}

export async function connectRelay(a, b, relay, { stay = false } = {}) {
  const links = () => [...relay.net.edges.values()].reduce((n, set) => n + set.size, 0)
  const before = links()
  await a.button('Link up')
  await b.button('Link up')
  await a.js('document.querySelector(".myCodeLookup").open=true')
  await b.wait('!!document.querySelector(".myCode code")?.textContent')
  const code = await b.js('document.querySelector(".myCode code").textContent')
  await a.fill('code', code)
  await a.button('Check')
  await a.button('We’re together · Confirm')
  await b.button('Review')
  await b.has('Your turn to confirm')
  assert.equal(links(), before)
  await b.button('We’re together · Confirm')
  await a.has('You’re linked!')
  await b.has('You’re linked!')
  assert.equal(links(), before + 2)
  if (stay) return
  await a.closeModal()
  await b.closeModal()
}
