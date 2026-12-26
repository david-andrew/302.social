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
const src = (p, selector) => p.js(`document.querySelector(${JSON.stringify(selector)})?.src`)
const hasImage = (p, selector) =>
  p.wait(`document.querySelector(${JSON.stringify(selector)})?.naturalWidth > 0`)
async function editor(p) {
  await p.button('Account and settings')
  await p.click('dialog .settingRow:has(.i-Pencil) button')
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
  await a.button('Account and settings')
  await a.click('dialog .settingRow:has(.i-Pencil) button')
  await a.fill('bio', 'Paints the harbor')
  await a.click('dialog .i-Image')
  await choose(a, 25, { type: 'text/plain', raw: 'not a picture' })
  await a.wait('!!document.querySelector(".toast.problem")')
  await a.js('document.querySelector(".toast").click()')
  await choose(a, 25, { type: 'image/jpeg', raw: 'not a picture either' })
  await a.wait('!!document.querySelector(".toast.problem")')
  await a.js('document.querySelector(".toast").click()')
  assert.equal(await src(a, preview), undefined)
  await choose(a, 190)
  await hasImage(a, preview)
  const chosen = await a.js(
    '(' +
      async function () {
        const image = document.querySelector('.portraitPreview img')
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = image.naturalWidth
        const ctx = canvas.getContext('2d')
        ctx.drawImage(image, 0, 0)
        const edge = ctx.getImageData(2, 20, 1, 1).data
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
  await a.snap('photo-chosen')
  await a.click(saveButton)
  await a.wait('document.querySelector("dialog [name=bio]")?.value==="Paints the harbor"')
  await hasImage(a, 'dialog .face img')
  await a.snap('profile-editor')
  await a.click(saveButton)
  await a.has('Profile updated.')
  await a.closeModal()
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
  await a.wait(
    `document.querySelector(${JSON.stringify(preview)}).src!==${JSON.stringify(chosen.src)}`,
  )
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
  await hasImage(a, preview)
  const text = await src(a, preview)
  assert.ok(text.length <= usualPhotoLength && usualPhotoLength < (maxPhotoBytes * 4) / 3)
  await a.js(`(()=>{const s=document.querySelector('dialog [name=audience]')
    s.value='self';s.dispatchEvent(new Event('change'))})()`)
  await a.click(saveButton)
  await a.wait('!document.querySelector("dialog .portraitPreview")')
  await a.closeModal()
  await hasImage(a, '.account .face img')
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
  await b.button('Profile')
  await b.click('main .i-Image')
  await choose(b, 140)
  await hasImage(b, preview)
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
    await hasImage(p, preview)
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
    await p.wait(
      `document.querySelector(${JSON.stringify(preview)}).src!==${JSON.stringify(first)}`,
    )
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
  await hasImage(p, preview)
  await p.button('Remove photo')
  assert.equal(await src(p, preview), undefined)
  await choose(p, 200)
  await hasImage(p, preview)
  const image = await src(p, preview)
  await p.has('Public photo.', 'dialog')
  await p.click('[name=consent]')
  await p.button('Create profile')
  await p.button('Later in Settings')
  await hasImage(p, '.account .face img')
  assert.equal(await src(p, '.account .face img'), image)
})
