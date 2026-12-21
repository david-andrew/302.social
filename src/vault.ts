import { get, set, del } from 'idb-keyval'
import { encode, decode, utf, type Identity } from 'llap/events'
type Seal = { salt: string; iv: string; data: string }
export type Vault = {
  version: 1
  id: string
  password: Seal
  passkey?: Seal & { credential: string }
}
export const stored = () => get<Vault>('302-v1')
export const store = (v: Vault) => set('302-v1', v)
export const forget = () => del('302-v1')
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
async function derive(password: string, salt: string) {
  const material = await crypto.subtle.importKey('raw', utf(password), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: decode(salt), iterations: 600000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
async function seal(me: Identity, key: CryptoKey, salt: string) {
  const iv = random(12)
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf(JSON.stringify(me)))
  return { salt, iv: encode(iv), data: encode(new Uint8Array(data)) }
}
export async function protect(me: Identity, password: string): Promise<Vault> {
  if (password.trim().length < 12)
    throw Error('Choose at least 12 characters. A few unrelated words work well.')
  const salt = encode(random(16))
  return { version: 1, id: me.id, password: await seal(me, await derive(password, salt), salt) }
}
async function deviceKey(credential: string, salt: string) {
  const response = (await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: decode(credential) }],
      extensions: {
        prf: { eval: { first: decode(salt) } },
      } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null
  const result = response?.getClientExtensionResults() as {
    prf?: { results?: { first: ArrayBuffer } }
  }
  if (!result?.prf?.results?.first)
    throw Error('This passkey can’t unlock local data. Use your passphrase instead.')
  return crypto.subtle.importKey('raw', result.prf.results.first, 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ])
}
export async function enablePasskey(me: Identity, name: string, v: Vault) {
  if (!window.PublicKeyCredential) throw Error('This browser doesn’t support passkeys.')
  const result = (await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: '302.social' },
      user: { id: decode(me.id), name: name + ' · ' + me.id.slice(0, 6), displayName: name },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' },
        { alg: -257, type: 'public-key' },
      ],
      authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
      extensions: { prf: {} } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null
  if (!result) throw Error('Passkey creation cancelled.')
  const salt = encode(random(32)),
    credential = encode(new Uint8Array(result.rawId))
  const key = await deviceKey(credential, salt)
  const next = { ...v, passkey: { ...(await seal(me, key, salt)), credential } }
  await store(next)
  return next
}
export async function unlock(v: Vault, password?: string): Promise<Identity> {
  if (v.version !== 1 || !v.password) throw Error('Choose a 302.social backup file.')
  const item = password === undefined ? v.passkey : v.password
  if (!item) throw Error('Use your passphrase on this device.')
  const key =
    password === undefined
      ? await deviceKey(v.passkey!.credential, item.salt)
      : await derive(password, item.salt)
  try {
    const raw = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decode(item.iv) },
      key,
      decode(item.data),
    )
    const me = JSON.parse(new TextDecoder().decode(raw))
    if (me.id !== v.id || !me.signKey || !me.boxKey) throw Error()
    return me
  } catch {
    throw Error('Couldn’t unlock this profile. Check the passphrase and backup.')
  }
}
export function backup(v: Vault) {
  const blob = new Blob([JSON.stringify({ version: 1, id: v.id, password: v.password })], {
    type: 'application/json',
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = '302-' + v.id.slice(0, 7) + '.302backup'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
