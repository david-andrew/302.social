import { useState, useSyncExternalStore, useRef, useEffect, type ReactNode } from 'react'
import {
  ChartNoAxesColumn,
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  CircleHelp,
  Home,
  MessagesSquare,
  Network as Nodes,
  Plus,
  QrCode,
  Search,
  Settings2,
  UserRound,
  X,
} from 'lucide-react'
import { Session } from '../session.ts'
import { type Open, type Modal, type Page, Ctx, errorText, Logo, Face } from './common.tsx'
import { More, Account } from './Account.tsx'
import { People, NetworkCard, Profile } from './Network.tsx'
import { LinkUp } from './LinkUp.tsx'
import { Feed, Compose, Topics, Thread } from './Feed.tsx'
import { Inbox, Chat } from './Messages.tsx'
const nav = [
  ['Home', Home],
  ['My network', Nodes],
  ['Messages', MessagesSquare],
  ['Saved', Bookmark],
  ['Profile', UserRound],
] as const
function Dialog({
  children,
  previous,
  close,
  back,
}: {
  children: ReactNode
  previous: boolean
  close: () => void
  back: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label="302.social"
      onCancel={(e) => {
        e.preventDefault()
        back()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="dialogBody">
        <div className="dialogTools">
          {previous && (
            <button className="icon" aria-label="Back" onClick={back}>
              <ArrowLeft />
            </button>
          )}
          <button onClick={close} aria-label="Close" className="icon">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function App({ s, open }: { s: Session; open: Open }) {
  useSyncExternalStore(s.subscribe, () => s.revision)
  const fresh = s.vault && !localStorage.getItem('welcome' + s.me.id)
  const [history, stack] = useState<Modal[]>(fresh ? [{ kind: 'backup' }] : [])
  const [page, pageTo] = useState<Page>('Home'),
    [query, queryTo] = useState(''),
    [busy, setBusy] = useState(false),
    [msg, notify] = useState(''),
    [error, fail] = useState('')
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 30000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    if (fresh) localStorage.setItem('welcome' + s.me.id, '1')
  }, [fresh])
  useEffect(() => {
    const t = setTimeout(() => notify(''), 3800)
    return () => clearTimeout(t)
  }, [msg])
  const me = s.me.id,
    paths = s.net.paths(me)
  const posts = Array.from(s.net.events.values())
    .filter((e) => e.body.type === 'post' && paths.has(e.author) && !s.net.removed.has(e.id))
    .sort((a, b) => b.time - a.time)
  function show(m: Modal) {
    fail('')
    stack((h) => [...h, m])
  }
  function close() {
    fail('')
    stack([])
  }
  function back() {
    fail('')
    stack((h) => h.slice(0, -1))
  }
  function go(p: Page) {
    close()
    pageTo(p)
    queryTo('')
    window.scrollTo(0, 0)
  }
  function search(q: string) {
    go('Home')
    queryTo(q)
  }
  async function run(f: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    fail('')
    try {
      await f()
    } catch (e) {
      fail(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const m = history.at(-1)
  const write = () => show({ kind: 'write' })
  const link = () => show({ kind: 'link' })
  const flash = (
    <>
      {error && (
        <button className="toast problem" role="alert" onClick={() => fail('')}>
          {error}
          <X />
        </button>
      )}
      {msg && !error && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
    </>
  )
  const box = (
    <div className="search">
      <Search />
      <input
        aria-label="Search"
        placeholder="Search people, topics, and places"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {query && (
        <button aria-label="Clear search" onClick={() => search('')}>
          <X />
        </button>
      )}
    </div>
  )
  return (
    <Ctx.Provider value={{ s, me, paths, posts, show, close, back, go, search, notify, run, busy }}>
      <header>
        <div className="wrap top">
          <button aria-label="Home" onClick={() => go('Home')}>
            <Logo />
          </button>
          {box}
          <div className="topActions">
            <button
              className="icon mobile"
              aria-label="Open search"
              onClick={() => show({ kind: 'find' })}
            >
              <Search />
            </button>
            <button className="secondary linkButton" onClick={link}>
              <QrCode />
              Link up
            </button>
            <button
              className="account"
              aria-label="Account and settings"
              onClick={() => show({ kind: 'settings' })}
            >
              <Face id={me} size={36} />
              <ChevronDown size={15} />
            </button>
          </div>
        </div>
      </header>
      <div className="wrap layout">
        <aside className="left">
          <nav>
            {nav.map(([label, Icon]) => (
              <button
                key={label}
                className={page === label && !query ? 'active' : ''}
                onClick={() => go(label)}
              >
                <Icon />
                {label}
              </button>
            ))}
          </nav>
          <button className="primary newPost" onClick={write}>
            <Plus />
            New post
          </button>
          {s.demo && (
            <div className="sample">
              <b>
                <span className="dot" />
                Sample network
              </b>
              <p>Try everything here. Changes reset on reload.</p>
              <button className="text" onClick={() => show({ kind: 'start' })}>
                Start my network <ArrowUpRight />
              </button>
            </div>
          )}
          <div className="foot">
            <button onClick={() => show({ kind: 'polls' })}>
              <ChartNoAxesColumn />
              Network polls
            </button>
            <button onClick={() => show({ kind: 'about' })}>
              <CircleHelp />
              Why 302?
            </button>
            <button onClick={() => show({ kind: 'settings' })}>
              <Settings2 />
              Settings
            </button>
          </div>
        </aside>
        <main>
          {s.demo && (
            <button className="try mobile" onClick={() => show({ kind: 'start' })}>
              Sample network <b>Start my own ↗</b>
            </button>
          )}
          {s.offline && (
            <p className="notice">
              Connection interrupted. These links may be out of date.{' '}
              <button className="text" onClick={() => run(() => s.refresh())}>
                Try again
              </button>
            </p>
          )}
          {page === 'Home' || page === 'Saved' ? (
            <Feed key={query + page} query={query} saved={page === 'Saved'} />
          ) : page === 'My network' ? (
            <People />
          ) : page === 'Messages' ? (
            <Inbox />
          ) : (
            <Profile id={me} />
          )}
        </main>
        <aside className="right">
          <NetworkCard />
          <Topics />
          <div className="fine">
            <button onClick={() => show({ kind: 'about' })}>How it works</button> ·{' '}
            <a href="/protocol/protocol.md" target="_blank">
              Open protocol ↗
            </a>
          </div>
        </aside>
      </div>

      {m ? (
        <Dialog key={history.length} previous={history.length > 1} close={close} back={back}>
          {m.kind === 'start' ? (
            <Account open={open} />
          ) : m.kind === 'profile' ? (
            <Profile id={m.id} />
          ) : m.kind === 'write' ? (
            <Compose />
          ) : m.kind === 'link' ? (
            <LinkUp />
          ) : m.kind === 'post' ? (
            <Thread id={m.id} />
          ) : m.kind === 'chat' ? (
            <Chat id={m.id} />
          ) : m.kind === 'photo' ? (
            <img className="largePhoto" src={m.src} alt={m.alt} />
          ) : m.kind === 'find' ? (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                search(String(new FormData(e.currentTarget).get('q')))
              }}
            >
              <h2>Search your network</h2>
              <input
                autoFocus
                name="q"
                defaultValue={query}
                placeholder="People, topics, and places"
              />
              <button className="primary">Search</button>
              <Topics />
            </form>
          ) : (
            <More modal={m} />
          )}
          {flash}
        </Dialog>
      ) : (
        flash
      )}
    </Ctx.Provider>
  )
}
