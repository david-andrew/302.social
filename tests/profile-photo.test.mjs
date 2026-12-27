// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './browser.mjs'
import { tab, phrase, connect, transfer } from './flows.mjs'
import { pair, privateSync } from './pair.mjs'
import { saveBackup, openFile } from './backup.mjs'
import { phone, options, setup, confirm } from './invited.mjs'
import {
  currentPortraits,
  maxPhotoBytes,
  portraitImage,
  usualPhotoLength,
} from '../docs/app/portraits.js'

// Draw a wide picture whose middle square differs from its ends. No photo of
// a person is needed, and the crop can be checked by color.
async function choose(p, hue, { type = 'image/jpeg', raw, noise = false } = {}) {
  await p.wait('!!document.querySelector("dialog[open] input[type=file]")')
  await p.js(
    '(' +
      async function (hue, type, raw, noise) {
        let file
        if (raw) file = new File([raw], 'notes.txt', { type })
        else {
          const canvas = document.createElement('canvas')
          canvas.width = 1500
          canvas.height = 900
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = 'black'
          ctx.fillRect(0, 0, 1500, 900)
          const sky = ctx.createLinearGradient(0, 0, 0, 900)
          sky.addColorStop(0, `hsl(${hue} 70% 78%)`)
          sky.addColorStop(1, `hsl(${hue} 60% 55%)`)
          ctx.fillStyle = sky
          ctx.fillRect(300, 0, 900, 900)
          ctx.fillStyle = `hsl(${(hue + 40) % 360} 85% 70%)`
          ctx.beginPath()
          ctx.arc(890, 300, 110, 0, 7)
          ctx.fill()
          for (const [i, y] of [560, 660, 760].entries()) {
            ctx.fillStyle = `hsl(${hue + 20 * i} 45% ${42 - 10 * i}%)`
            ctx.beginPath()
            ctx.moveTo(300, 900)
            for (let x = 300; x <= 1200; x += 10)
              ctx.lineTo(x, y + 70 * Math.sin(x / (110 + 30 * i) + i * 2))
            ctx.lineTo(1200, 900)
            ctx.fill()
          }
          if (noise) {
            const data = ctx.getImageData(300, 0, 900, 900)
            for (let i = 0; i < data.data.length; i++)
              if (i % 4 < 3) data.data[i] = Math.random() * 255
            ctx.putImageData(data, 300, 0)
          }
          const blob = await new Promise((done) => canvas.toBlob(done, type))
          file = new File([blob], 'IMG_0042.jpg', { type })
        }
        const files = new DataTransfer()
        files.items.add(file)
        const input = document.querySelector('dialog[open] input[type=file]')
        input.files = files.files
        input.dispatchEvent(new Event('change'))
      }.toString() +
      ')(' +
      [hue, type, raw, noise].map((v) => JSON.stringify(v) ?? 'undefined').join() +
      ')',
  )
}
const preview = '.portraitPreview img'
const waitForCrop = (p) => p.wait('!!document.querySelector("dialog .cropFrame canvas")')
const src = (p, selector) => p.js(`document.querySelector(${JSON.stringify(selector)})?.src`)
const hasImage = (p, selector) =>
  p.wait(`document.querySelector(${JSON.stringify(selector)})?.naturalWidth > 0`)
async function editor(p) {
  await p.button('Profile')
  await p.button('Edit profile')
  await p.click('dialog .i-Image')
  await p.wait('!!document.querySelector("dialog .portraitPreview")')
}
const saveButton = 'dialog button[type=submit]'

test('choose, replace and remove a photo that a friend sees beside the name', async (t) => {
  const site = await fixture(t)
  const a = await tab(site, { width: 390, height: 844 })
  const b = await tab(site)
  await a.enroll('Fern')
  await b.enroll('Cody')
  // Unsaved words stay put while the photo is open.
  await a.button('Profile')
  await a.button('Edit profile')
  await a.fill('bio', 'Paints the harbor')
  await a.button('Add a photo')
  await choose(a, 25, { type: 'text/plain', raw: 'not a picture' })
  await a.wait('!!document.querySelector(".toast.problem")')
  await a.js('document.querySelector(".toast").click()')
  await choose(a, 25, { type: 'image/jpeg', raw: 'not a picture either' })
  await a.wait('!!document.querySelector(".toast.problem")')
  await a.js('document.querySelector(".toast").click()')
  assert.equal(await src(a, preview), undefined)
  await choose(a, 190)
  await waitForCrop(a)
  await a.snap('photo-chosen')
  await a.click(saveButton)
  await a.wait('document.querySelector("dialog [name=bio]")?.value==="Paints the harbor"')
  await hasImage(a, 'dialog .face img')
  const chosen = await a.js(
    '(' +
      async function () {
        const image = document.querySelector('dialog .face img')
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = image.naturalWidth
        const ctx = canvas.getContext('2d')
        ctx.drawImage(image, 0, 0)
        const edge = ctx.getImageData(10, 128, 1, 1).data
        const text = atob(image.src.split(',')[1])
        return {
          width: image.naturalWidth,
          height: image.naturalHeight,
          src: image.src,
          edge: Math.max(...edge.slice(0, 3)),
          exif: text.includes('Exif'),
        }
      }.toString() +
      ')()',
  )
  assert.equal(chosen.width, 256)
  assert.equal(chosen.height, 256)
  assert.ok(chosen.edge > 100, 'the black ends were cropped away')
  assert.equal(chosen.exif, false)
  assert.ok(chosen.src.length <= usualPhotoLength)
  await a.snap('profile-editor')
  await a.click(saveButton)
  await a.has('Profile updated.')
  await a.button('Home')
  assert.equal(await src(a, '.account .face img'), chosen.src)
  assert.equal(
    await a.js('document.querySelector(".account .face").getAttribute("aria-hidden")'),
    'true',
  )
  await connect(a, b)
  for (const [p, text] of [
    [a, 'The tide is out until four'],
    [b, 'Bringing the big kettle'],
  ]) {
    await p.button('Write a post')
    await p.fill('text', text)
    await p.button('Post publicly')
    await p.has(text, 'main')
  }
  await transfer(a, b)
  await transfer(b, a)
  await hasImage(b, 'main article .face img')
  assert.equal(await src(b, 'main article .face img'), chosen.src)
  assert.ok(
    await b.js('[...document.querySelectorAll("main article .face")].some(f=>f.textContent==="C")'),
  )
  await b.snap('feed-photo-and-letter')
  await b.button('Messages')
  await b.button('Message')
  await b.fill('text', 'See you by the slipway')
  await b.button('Save to chat')
  await b.has('See you by the slipway', '.bubbles')
  await b.closeModal()
  await b.snap('chats-photo')
  // A damaged image falls back to the letter without leaving a broken icon.
  await b.js('document.querySelector("main .face img").src="data:image/jpeg;base64,/9j/AAAA"')
  await b.wait('[...document.querySelectorAll("main .face")].some(f=>f.textContent==="F")')

  await editor(a)
  await choose(a, 330)
  await waitForCrop(a)
  await a.click(saveButton)
  await a.wait('!document.querySelector("dialog .portraitPreview")')
  await a.closeModal()
  const second = await src(a, '.account .face img')
  assert.notEqual(second, chosen.src)
  await transfer(a, b)
  await b.button('Home')
  await b.wait(`document.querySelector("main article .face img")?.src===${JSON.stringify(second)}`)

  await editor(a)
  await a.snap('photo-remove')
  await a.click('dialog .i-Trash2')
  await a.wait('!document.querySelector(".account .face img")')
  await a.closeModal()
  await transfer(a, b)
  await b.wait('!document.querySelector("main .face img")')
  assert.deepEqual(
    site.errors.filter((e) => !/ERR_INVALID_URL|Failed to load/.test(e)),
    [],
  )
  await a.clean()
})

test('a detailed picture still fits, and its audience can be limited', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  await a.enroll('Noor')
  await editor(a)
  await choose(a, 90, { type: 'image/png', noise: true })
  await waitForCrop(a)
  await a.js(`(()=>{const s=document.querySelector('dialog [name=audience]')
    s.value='self';s.dispatchEvent(new Event('change'))})()`)
  await a.click(saveButton)
  await a.wait('!document.querySelector("dialog .portraitPreview")')
  await a.closeModal()
  await hasImage(a, '.account .face img')
  const text = await src(a, '.account .face img')
  assert.ok(text.length <= usualPhotoLength && usualPhotoLength < (maxPhotoBytes * 4) / 3)
  await editor(a)
  await a.button('Adjust crop')
  await waitForCrop(a)
  assert.equal(await a.js('document.querySelector("dialog [name=audience]").value'), 'self')
  await zoomTo(a, 140)
  await a.button('Save photo')
  await a.wait('!document.querySelector("dialog .portraitPreview")')
  await a.closeModal()
  await a.button('Account and settings')
  await a.button('Privacy')
  await a.has('Profile photo', 'dialog .privacyItems')
  await a.has('Only me', 'dialog .privacyItems')
  await a.clean()
})

test('a linked device can set the photo, and a backup brings it back', async (t) => {
  const site = await fixture(t)
  const a = await tab(site)
  const b = await tab(site, { width: 390, height: 844 })
  await a.enroll('Imre')
  await pair(a, b)
  for (const device of [a, b]) {
    await device.button('Account and settings')
    await device.has('Privacy', '.settingsMenu')
    assert.doesNotMatch(
      await device.js('document.querySelector(".settingsMenu").textContent'),
      /Edit profile|Profile photo/,
    )
    await device.closeModal()
  }
  await b.button('Profile')
  await b.button('Add a photo')
  await choose(b, 140)
  await waitForCrop(b)
  await b.click(saveButton)
  await hasImage(b, '.account .face img')
  const photo = await src(b, '.account .face img')
  await privateSync(b, a)
  await a.wait(`document.querySelector(".account .face img")?.src===${JSON.stringify(photo)}`)
  const file = await saveBackup(site, a)
  const c = await tab(site)
  await c.button('I have a profile')
  await openFile(c, file)
  await c.fill('password', phrase)
  await c.button('Unlock')
  await c.wait(
    `document.querySelector(".account .face img")?.src===${JSON.stringify(photo)}`,
    12000,
  )
  await a.clean()
  await b.clean()
})

test(
  'joining a group reviews an earlier photo, then replaces it through the service',
  options,
  async (t) => {
    const { site, url, r } = await setup(t)
    const p = await tab(site, phone)
    await p.enroll('Bly')
    await editor(p)
    await choose(p, 60)
    await waitForCrop(p)
    await p.click(saveButton)
    await p.wait('!document.querySelector("dialog .portraitPreview")')
    await p.closeModal()
    const first = await src(p, '.account .face img')
    await p.js('location.hash=' + JSON.stringify(new URL(url).hash))
    await p.has('Join this group?', 'dialog')
    await hasImage(p, '.signupList .signupPortrait')
    assert.equal(await src(p, '.signupPortrait'), first)
    await p.click('[name=shareEarlier]')
    await confirm(p, false)
    const shared = () =>
      [...currentPortraits(r.net).values()].map((e) => portraitImage(r.net, e.event))
    assert.deepEqual(shared(), [first])
    await editor(p)
    await choose(p, 280)
    await waitForCrop(p)
    await p.click(saveButton)
    await p.wait('!document.querySelector("dialog .portraitPreview")')
    await p.closeModal()
    const second = await src(p, '.account .face img')
    assert.notEqual(second, first)
    assert.deepEqual(shared(), [second])
    await p.clean()
  },
)

test('a signup photo can be reviewed and removed without losing the form', async (t) => {
  const site = await fixture(t),
    p = await tab(site, { width: 390, height: 844 })
  await p.button('Create a profile')
  await p.fill('name', 'Marigold')
  await p.fill('password', phrase)
  await p.js('document.querySelector("dialog input[type=file]").closest("details").open=true')
  await choose(p, 130)
  await waitForCrop(p)
  await p.button('Remove photo')
  assert.equal(await p.js('!!document.querySelector(".cropFrame")'), false)
  await choose(p, 200)
  await waitForCrop(p)
  await zoomTo(p, 400)
  await p.snap('signup-crop')
  await p.has('Public photo.', 'dialog')
  await p.click('[name=consent]')
  await p.button('Create profile')
  await p.button('Later in Settings')
  await hasImage(p, '.account .face img')
  assert.equal(await p.js('document.querySelector(".account .face img").naturalWidth'), 225)
  await p.clean()
})

async function zoomTo(p, value) {
  await p.js(`(() => {
    const slider = document.querySelector('.cropControls input')
    slider.value=${value}
    slider.dispatchEvent(new Event('input'))
  })()`)
}

const position = async (p) =>
  p.js(`(() => {
    const r=document.querySelector('.cropFrame canvas').getBoundingClientRect()
    return { x:r.left+r.width/2, y:r.top+r.height/2, diameter:r.width*0.8 }
  })()`)
const zoomValue = (p) => p.js('document.querySelector(".cropControls input").valueAsNumber')
const pixels = (p) =>
  p.js(`(() => {
    const img = document.querySelector('.account .face img')
    const c = document.createElement('canvas')
    c.width=c.height=img.naturalWidth
    const ctx=c.getContext('2d')
    ctx.drawImage(img,0,0)
    const sample = (x,y) => [...ctx.getImageData(x,y,1,1).data].slice(0,3)
    return { corner:sample(3,3), center:sample(c.width/2,c.height/2), edge:sample(c.width-8,c.height/2) }
  })()`)

test('dragging to an edge, resetting and adjusting a saved circle on a narrow phone', async (t) => {
  const site = await fixture(t)
  const p = await tab(site, { width: 320, height: 640 })
  await p.enroll('Juniper')
  await editor(p)
  await choose(p, 200)
  await waitForCrop(p)
  await p.snap('narrow-crop')
  assert.ok(
    await p.js(
      `[...document.querySelectorAll('.cropControls, dialog')].every(el=>el.scrollWidth<=el.clientWidth+1)`,
    ),
  )
  const { x, y, diameter } = await position(p)
  const mouse = (type, x, y) =>
    p.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
    })
  await zoomTo(p, 300)
  await p.button('Reset')
  assert.equal(await zoomValue(p), 100)
  await zoomTo(p, 200)
  // Drag the black strip at the left of the original all the way to the center.
  await mouse('mousePressed', x, y)
  await mouse('mouseMoved', x + diameter * 1.5, y)
  await mouse('mouseReleased', x + diameter * 1.5, y)
  await p.snap('narrow-crop-moved')
  await p.button('Save photo')
  await hasImage(p, '.account .face img')
  await p.closeModal()
  const saved = await src(p, '.account .face img')
  const { corner, center, edge } = await pixels(p)
  assert.ok(Math.max(...center) < 15, 'drag selected the black strip')
  assert.ok(Math.max(...edge) > 100, 'picture stops moving at its boundary')
  assert.ok(Math.min(...corner) > 245, 'corners outside the circle were discarded')
  await editor(p)
  await p.button('Adjust crop')
  await waitForCrop(p)
  await zoomTo(p, 250)
  await p.closeModal()
  assert.equal(await src(p, '.account .face img'), saved)
  await editor(p)
  await p.button('Adjust crop')
  await waitForCrop(p)
  await zoomTo(p, 300)
  await p.js('document.querySelector(".cropFrame canvas").focus()')
  for (let i = 0; i < 7; i++)
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', modifiers: 8 })
  await p.button('Save photo')
  await p.wait(`document.querySelector('.account .face img')?.src!==${JSON.stringify(saved)}`)
  await hasImage(p, '.account .face img')
  assert.ok(Math.max(...(await pixels(p)).center) > 100, 'keyboard nudges changed the saved crop')
  await p.clean()
})

test('pinch, lift and tap to center a detail without scrolling the dialog', async (t) => {
  const site = await fixture(t)
  const p = await tab(site, phone)
  await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
  await p.enroll('Sunset')
  await editor(p)
  await choose(p, 20)
  await waitForCrop(p)
  const { x, y, diameter } = await position(p)
  const touch = (type, ...touchPoints) => p.send('Input.dispatchTouchEvent', { type, touchPoints })
  const finger = (id, dx, dy = 0) => ({ x: x + dx * diameter, y: y + dy * diameter, id })
  const before = await p.js('document.querySelector("dialog").scrollTop')
  await touch('touchStart', finger(1, -0.1), finger(2, 0.1))
  await touch('touchMove', finger(1, -0.2), finger(2, 0.2))
  await touch('touchEnd')
  const zoom = await zoomValue(p)
  assert.ok(zoom > 190 && zoom < 210, String(zoom))
  // At 2x the visible square covers 450 source pixels.
  await touch('touchStart', finger(1, 140 / 450, -150 / 450))
  await touch('touchEnd')
  assert.equal(await p.js('document.querySelector("dialog").scrollTop'), before)
  await p.snap('pinch-crop')
  await p.size(phone.height, phone.width)
  assert.equal(await zoomValue(p), zoom)
  await p.button('Save photo')
  await hasImage(p, '.account .face img')
  const { center } = await pixels(p)
  assert.ok(center[0] > center[2] + 80 && center[1] > center[2] + 80, 'center is the yellow sun')
  await p.clean()
})
