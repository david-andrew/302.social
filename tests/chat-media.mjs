// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from 'node:url'
import { media } from './media.mjs'

const audio = async (p) => {
  await p.send('Page.bringToFront')
  await p.js('(' + media.toString() + ')()')
}
const silent = (p) => p.wait('captures.length > 0 && captures.every(t=>t.readyState==="ended")')
const ready = (p) => p.wait('document.querySelector("dialog audio")?.readyState >= 1')
async function record(p) {
  await p.button('Voice note')
  await p.button('Start recording')
  await p.has('Stop recording', 'dialog')
  await p.wait('document.querySelector("[role=timer]")?.textContent.startsWith("1s")')
  await p.button('Stop recording')
  await silent(p)
  await ready(p)
}
export async function choosePhoto(p) {
  const { root } = await p.send('DOM.getDocument')
  const { nodeId } = await p.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: 'dialog[open] input[type=file]',
  })
  await p.send('DOM.setFileInputFiles', {
    nodeId,
    files: [fileURLToPath(new URL('./fixtures/photos/scene6.jpg', import.meta.url))],
  })
}
async function photo(p) {
  await p.button('Photo')
  await p.has('Choose a photo', 'dialog')
  await choosePhoto(p)
  await p.wait('document.querySelector(".messageMedia img")?.naturalWidth > 0')
  await p.fill('alt', 'A quiet place to meet')
  await p.fill('caption', 'Near the old station')
}
export { audio, record, silent, ready, photo }
