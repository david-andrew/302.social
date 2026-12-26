// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
export const phrase = 'this phrase belongs to a throwaway test'
const q = JSON.stringify
export async function tab(site, { startPath = '/', ...options } = {}) {
  const page = await site.page({ path: null, ...options })
  const { js, wait } = page
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    // Link up can open in any test without ever using public infrastructure.
    // An address outside this computer fails at once, as with no signal. The
    // WebRTC suites route sockets to loopback.
    source: `navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException("No test device","NotFoundError")}
      window.WebSocket = class extends WebSocket {
        constructor(url, ...args) {
          if (!['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname)) {
            const dead = {readyState:0,close(){}}
            setTimeout(() => dead.onerror?.(), 10)
            return dead
          }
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
  // The first code only names a person. Their history takes the words first.
  const code = async () => {
    return wait('document.querySelector("dialog [name=invitation]")?.value')
  }
  const useCode = async (value) => {
    await wait('!!document.querySelector("dialog [name=invite]")')
    await js('document.querySelector("dialog [name=invite]").closest("details").open=true')
    await fill('invite', value)
    await button('Use this code')
  }
  const words = async () => {
    await wait('document.querySelectorAll("dialog .wordList b").length===8')
    return js('[...document.querySelectorAll("dialog .wordList b")].map(b=>b.textContent)')
  }
  const match = async () => {
    await words()
    await button('Words match · Link and share')
  }
  const packet = async () => {
    return wait('document.querySelector("dialog [name=mine]")?.value')
  }
  const accept = async (update) => {
    await wait('!!document.querySelector("dialog :is([name=invite],[name=theirs])")')
    if (await js('!!document.querySelector("dialog [name=invite]")')) return useCode(update)
    await js('document.querySelector("dialog [name=theirs]").closest("details").open=true')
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
  return {
    ...page,
    has,
    button,
    fill,
    enroll,
    code,
    useCode,
    words,
    match,
    packet,
    accept,
    ready,
    closeModal,
    clean,
  }
}
// Read each other’s first codes and stop at the words. Without a connection
// between the phones, each person says when the other has their code.
export async function introduce(a, b) {
  await a.button('Link up')
  await b.button('Link up')
  const [mine, theirs] = [await a.code(), await b.code()]
  await a.useCode(theirs)
  await b.useCode(mine)
  for (const p of [a, b]) {
    const next =
      '[...document.querySelectorAll("dialog button")].find(b=>b.textContent.trim()==="They’ve scanned it")'
    await p.wait('!!(document.querySelector("dialog .wordList") || ' + next + ')', 12000)
    await p.js(next + '?.click()')
  }
  assert.deepEqual(await a.words(), await b.words())
}
// Pass the latest code back and forth until both screens are finished. After an
// earlier removal the two have to compare once more along the way.
export async function finish(a, b) {
  const heading = (p) => p.js('document.querySelector("dialog h2").textContent')
  const over = /You’re linked!|Check both screens/
  await a.wait(
    '/Take turns|Exchange updates|Waiting|once more|Saving|linked|Check/.test(document.querySelector("dialog h2").textContent)',
  )
  // With a connection the two phones finish by themselves.
  if (!(await a.js('!!document.querySelector("dialog .exchange")'))) {
    for (const p of [a, b])
      await p.wait(
        'document.querySelector("dialog")?.innerText.includes("Both screens confirmed")',
        14000,
      )
    return
  }
  for (let turn = 0; turn < 8; turn++) {
    const [from, to] = turn % 2 ? [b, a] : [a, b]
    if (!over.test(await heading(to))) {
      const update = await from.packet()
      await to.js('document.querySelector("dialog .dialogBody").dataset.before=""')
      await to.accept(update)
      await to.wait('!document.querySelector("dialog [data-before]")')
      if ((await heading(to)) === 'Compare once more') await to.match()
      await to.wait(
        '/linked!|Check both|Finish before/.test(document.querySelector("dialog").innerText)',
      )
    }
    if (over.test(await heading(a)) && over.test(await heading(b))) break
  }
  for (const p of [a, b]) {
    if ((await heading(p)) === 'Check both screens') await p.button('Both screens are ready')
    await p.has('You’re linked!', 'dialog h2')
  }
}
export async function connect(a, b) {
  await introduce(a, b)
  await a.match()
  await b.match()
  await finish(a, b)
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
