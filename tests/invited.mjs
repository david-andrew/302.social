// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { localTLS } from './tls.mjs'
import { phrase } from './flows.mjs'
import { invitationText } from '../docs/protocol/relay-access.js'

const relaySource = new URL('../../llap/protocol/relay.js', import.meta.url)
const options = { skip: !existsSync(relaySource) }
const phone = { width: 375, height: 812 }
async function setup(t, settings = {}, pages) {
  const { relay } = await import(relaySource)
  const { site: origin, instance, provider } = await localTLS(t, pages)
  const site = {
    ...origin,
    url: provider,
    page: async (options) => {
      const raw = await origin.page(options)
      return { ...raw, go: (path = '/') => raw.go(new URL(path, provider).href) }
    },
  }
  const traffic = []
  let current
  const base = await instance((req, res) => {
    traffic.push({
      method: req.method,
      path: req.url,
      referer: req.headers.referer,
      cookie: req.headers.cookie,
    })
    return current.handle(req, res)
  })
  const file = join(site.profile, 'group.sqlite')
  current = await relay(file, { ...settings, accessOrigin: base })
  t.after(() => {
    current.close()
  })
  const invite = current.access.issue({ host: true })
  const url = site.url + '/#' + invitationText(invite)
  return {
    get r() {
      return current
    },
    url,
    site,
    traffic,
    file,
    base,
    async restart() {
      current.close()
      current = await relay(file, { ...settings, accessOrigin: base })
    },
  }
}
async function open(p, url) {
  await p.send('Page.navigate', { url })
  await p.has('An invitation to join friends')
  assert.equal(await p.js('location.hash'), '')
}
async function create(p, url, name) {
  await open(p, url)
  await p.button('Create a profile')
  await p.fill('name', name)
  await p.fill('password', phrase)
  await p.click('[name=consent]')
  await p.button('Create profile')
  await p.has('Join your friends?', 'dialog')
}
async function confirm(p, fresh = true) {
  await p.click('[name=agree]')
  await p.button('Join this service')
  if (fresh) await p.button('Later in Settings')
  await p.wait('!document.querySelector("dialog[open]")')
  await p.ready()
}
async function getInvite(p) {
  await p.button('Account and settings')
  await p.button('Invite a friend')
  await p.button('Make one invitation')
  await p.wait('document.querySelector("dialog [name=invitationUrl]")?.value')
  const url = await p.js('document.querySelector("dialog [name=invitationUrl]").value')
  await p.button('Done')
  return url
}

export { phone, options, setup, create, open, confirm, getInvite }
