// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync } from 'node:fs'
import { serve } from '../server.mjs'
import { fixture } from './browser.mjs'
import { tab, phrase } from './flows.mjs'

const relaySource = new URL('../../llap/protocol/relay.js', import.meta.url)
export const onRelay = { skip: !existsSync(relaySource) }
export async function peopleSite(t) {
  const { relay } = await import(relaySource)
  const r = await relay(':memory:')
  t.after(() => r.close())
  const site = await fixture(t, (req, res) =>
    req.url.startsWith('/v1/') ? r.handle(req, res) : serve(req, res),
  )
  const url = site.url.replace('127.0.0.1', 'localhost')
  const open = async (name, context) => {
    const p = await tab(site, { width: 340, height: 740, context })
    await p.go(url)
    if (name) await p.enroll(name, url)
    if (context) await unlockHere(p)
    return p
  }
  return { site, open, r, url }
}
export async function unlockHere(p, pass = phrase) {
  await p.wait('!!document.querySelector(".gate [name=password]")')
  if (await p.js('!!document.querySelector(".gate .usePassword:not([open])")'))
    await p.click('.usePassword summary')
  await p.fill('password', pass)
  await p.button('Unlock')
  await p.ready()
}
export async function profileOf(p, name) {
  await p.button('My network')
  await p.click('.person button[title=' + JSON.stringify(name) + ']')
}
export async function authenticator(p) {
  await p.send('WebAuthn.enable')
  return p.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      automaticPresenceSimulation: true,
      isUserVerified: true,
      hasPrf: true,
    },
  })
}
