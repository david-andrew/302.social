import { createContext, useContext, type ReactNode } from 'react'
import { Session } from '../session.ts'
import { type SignedEvent } from 'llap/events'
export type Open = (session: Session) => void
export type Modal =
  | { kind: 'profile' | 'post' | 'report' | 'cut' | 'chat' | 'confirmRemove'; id: string }
  | {
      kind:
        | 'start'
        | 'link'
        | 'about'
        | 'edit'
        | 'settings'
        | 'write'
        | 'backup'
        | 'verify'
        | 'find'
        | 'polls'
    }
  | { kind: 'photo'; src: string; alt: string }
export type Page = 'Home' | 'My network' | 'Messages' | 'Saved' | 'Profile'
type Context = {
  s: Session
  me: string
  paths: Map<string, string[]>
  posts: SignedEvent[]
  show: (m: Modal) => void
  close: () => void
  back: () => void
  go: (p: Page) => void
  search: (q: string) => void
  notify: (msg: string) => void
  run: (f: () => Promise<unknown>) => Promise<void>
  busy: boolean
}
export const Ctx = createContext<Context>(null!)
export const useApp = () => useContext(Ctx)
export const format = (v: string) => v.match(/.{1,4}/g)?.join(' ') ?? ''
export function age(t: number) {
  const m = Math.max(0, Math.floor((Date.now() - t) / 60000))
  return m < 1
    ? 'now'
    : m < 60
      ? m + 'm'
      : m < 1440
        ? Math.floor(m / 60) + 'h'
        : m < 10080
          ? Math.floor(m / 1440) + 'd'
          : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
export function errorText(e: unknown) {
  if (e instanceof Error) {
    if (e.name === 'NotAllowedError')
      return 'That request was cancelled or unavailable. Try your passphrase instead.'
    if (e.name === 'TypeError' && /fetch/i.test(e.message))
      return 'You’re offline. Reconnect and try again.'
    if (e.message.startsWith('[')) return 'Check the length and format of your entry.'
    return e.message
  }
  return 'Something went wrong. Please try again.'
}
export function Logo() {
  return (
    <span className="logo">
      <svg width="39" height="36" viewBox="0 0 42 38" fill="none" aria-hidden>
        <path
          d="M4 28V22Q4 10 16 10H36M27 2L36 10L27 18M14 19V22Q14 29 21 29H36"
          stroke="currentColor"
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      302<span>.social</span>
    </span>
  )
}
export function Face({ id, size = 40 }: { id: string; size?: number }) {
  const { s } = useApp()
  const src = s.demo?.photos.get(id)
  return (
    <span
      className="face"
      style={{
        width: size,
        height: size,
        backgroundColor: ['#fce3d3', '#c8e8db', '#d9e4fb', '#f9e9b6'][id.charCodeAt(0) % 4],
        fontSize: size * 0.39,
      }}
    >
      {src ? <img src={src} alt="" /> : s.net.people.get(id)?.name.slice(0, 1).toUpperCase()}
    </span>
  )
}
export function Person({
  id,
  detail,
  children,
}: {
  id: string
  detail?: string
  children?: ReactNode
}) {
  const { s, show, paths } = useApp()
  const d = (paths.get(id)?.length ?? 1) - 1
  return (
    <div className="person">
      <button onClick={() => show({ kind: 'profile', id })}>
        <Face id={id} />
        <span>
          <b>{s.net.people.get(id)?.name}</b>
          <small>{detail ?? (d === 1 ? 'Direct link' : d ? d + ' links away' : 'You')}</small>
        </span>
      </button>
      {children}
    </div>
  )
}
