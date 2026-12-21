// SPDX-License-Identifier: AGPL-3.0-only
import { join } from 'node:path'
import { existsSync } from 'node:fs'
export async function saveBackup(site, a) {
  await site.call('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: site.profile,
    eventsEnabled: true,
    browserContextId: a.context,
  })
  await a.button('Account and settings')
  await a.button('Back up profile')
  await a.button('Download backup')
  await a.has('Backup requested')
  const metadata = site.events.find((e) => e.method === 'Browser.downloadWillBegin')
  const file = join(site.profile, metadata?.params?.suggestedFilename ?? 'missing')
  for (let n = 0; n < 100 && !existsSync(file); n++)
    await new Promise((resolve) => setTimeout(resolve, 25))
  return file
}
export async function openFile(b, file) {
  const { root } = await b.send('DOM.getDocument')
  const { nodeId } = await b.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: 'dialog[open] input[type=file]',
  })
  await b.send('DOM.setFileInputFiles', { nodeId, files: [file] })
}
