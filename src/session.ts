import { type Body, type Identity, type SignedEvent, verify, identity, encrypt } from 'llap/events'
import { Network, sync } from 'llap/network'
import { example, type Sample } from './demo.ts'
import { protect, store, unlock, type Vault } from './vault.ts'

export class Session {
  net = new Network()
  demo?: Sample
  me: Identity
  vault?: Vault
  saved = new Set<string>()
  following = new Set<string>()
  revision = 0
  listeners = new Set<() => void>()
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  notify = () => {
    this.revision++
    this.listeners.forEach((f) => f())
  }
  cursor = 0
  queue = Promise.resolve()
  offline = false
  stream?: EventSource
  constructor(me: Identity, vault?: Vault) {
    this.me = me
    this.vault = vault
    if (vault)
      for (const key of ['saved', 'following'] as const)
        this[key] = new Set(JSON.parse(localStorage.getItem(me.id + key) ?? '[]'))
  }
  toggle(key: 'saved' | 'following', id: string) {
    const set = this[key]
    if (set.has(id)) set.delete(id)
    else set.add(id)
    if (!this.demo) localStorage.setItem(this.me.id + key, JSON.stringify([...set]))
    this.notify()
  }
  refresh() {
    if (this.demo) return Promise.resolve()
    const job = this.queue.then(async () => {
      const old = this.cursor
      this.cursor = await sync(this.net, '', this.cursor)
      if (this.offline || old !== this.cursor) {
        this.offline = false
        this.notify()
      }
    })
    this.queue = job.catch(() => {
      this.offline = true
      this.notify()
    })
    return job
  }
  watch() {
    if (this.demo) return
    const stream = (this.stream = new EventSource('/v1/updates'))
    stream.onmessage = (e) => {
      if (this.offline || Number(e.data) !== this.cursor) void this.refresh().catch(() => {})
    }
    stream.onerror = () => {
      this.offline = true
      this.notify()
    }
    return () => stream.close()
  }
  async send(body: Body, as = this.me): Promise<SignedEvent> {
    if (!this.demo) await this.refresh()
    const wire = await this.net.make(as, body)
    if (this.demo) {
      const e = await this.net.ingest(wire, true)
      this.notify()
      return e
    }
    const response = await fetch('/v1/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(wire),
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok)
      throw Error(
        (await response.json().catch(() => ({}))).error ?? 'Couldn’t send this. Please try again.',
      )
    const event = await verify(wire)
    await this.refresh()
    if (!this.net.events.has(event.id))
      throw Error('Couldn’t confirm delivery. Check your network before retrying.')
    return event
  }
  async message(to: string, text: string) {
    await this.send(await encrypt(this.me, to, this.net.people.get(to)!.box, text))
  }
  meet(to: string, as = this.me) {
    return this.send({ type: 'meet', to, epoch: this.net.epoch(as.id, to) }, as)
  }
  static async sample() {
    const demo = await example()
    const s = new Session(demo.me)
    s.demo = demo
    s.net = demo.net
    s.following = new Set([1, 3, 6].map((i) => demo.keys[i].id))
    return s
  }
  static async create(name: string, password: string) {
    const me = await identity(),
      v = await protect(me, password)
    const s = new Session(me, v)
    await s.send({ type: 'profile', name, box: me.box, bio: '' })
    await store(v)
    return s
  }
  static async resume(v: Vault, password?: string) {
    const me = await unlock(v, password),
      s = new Session(me, v)
    await s.refresh()
    if (s.net.people.get(me.id)?.box !== me.box)
      throw Error('This network doesn’t know your profile yet. Try the site where you created it.')
    await store(v)
    return s
  }
}
