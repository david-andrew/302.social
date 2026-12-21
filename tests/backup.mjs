// SPDX-License-Identifier: AGPL-3.0-only
import { join } from 'node:path'
export async function saveBackup(site, a) {
  await site.call('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: site.profile,
    eventsEnabled: true,
    browserContextId: a.context,
  })
  await a.button('Account and settings')
  await a.button('Back up profile')
  const start = site.events.length
  await a.button('Download backup')
  await a.has('Backup requested')
  const file = await site.download(start)
  return file.filePath ?? join(site.profile, file.suggestedFilename)
}
export async function openFile(b, file) {
  const { root } = await b.send('DOM.getDocument')
  const { nodeId } = await b.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: 'dialog[open] input[type=file]',
  })
  await b.send('DOM.setFileInputFiles', { nodeId, files: [file] })
}
