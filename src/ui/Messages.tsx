import { useState, useRef, useEffect } from 'react'
import { LockKeyhole, Send } from 'lucide-react'
import { Session } from '../session.ts'
import { decrypt } from 'llap/events'
import { useApp, age, Person } from './common.tsx'
function messages(s: Session) {
  return [...s.net.events.values()].filter(
    (e) => e.body.type === 'dm' && (e.author === s.me.id || e.body.to === s.me.id),
  )
}
export function Inbox() {
  const { s, paths, show, me } = useApp()
  const [q, query] = useState('')
  const recent = new Map<string, number>()
  for (const e of messages(s))
    if (e.body.type === 'dm') recent.set(e.author === me ? e.body.to : e.author, e.time)
  const ids = [...paths.keys()]
    .filter(
      (p) =>
        p !== me &&
        s.net.canMessage(me, p) &&
        s.net.people.get(p)!.name.toLowerCase().includes(q.toLowerCase()),
    )
    .sort((a, b) => (recent.get(b) ?? 0) - (recent.get(a) ?? 0))
  return (
    <>
      <h1>Messages</h1>
      <div className="panel stack">
        <p>
          <LockKeyhole size={16} /> Message anyone connected to you. Only you two can read the text.
          Who wrote to whom is public.
        </p>
        <input
          placeholder="Find someone in your network"
          value={q}
          onChange={(e) => query(e.target.value)}
        />
        {ids.map((id) => (
          <Person
            key={id}
            id={id}
            detail={recent.has(id) ? 'Last message · ' + age(recent.get(id)!) : undefined}
          >
            <button className="secondary" onClick={() => show({ kind: 'chat', id })}>
              Message
            </button>
          </Person>
        ))}
        {!ids.length && (
          <p>{q ? 'No matches in your network.' : 'Link up in person to start a conversation.'}</p>
        )}
      </div>
    </>
  )
}
export function Chat({ id }: { id: string }) {
  const { s, run, busy, me } = useApp()
  const [lines, load] = useState<{ id: string; text: string; mine: boolean }[]>([])
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    const peer = s.net.people.get(id)!
    const thread = messages(s).filter(
      (e) => e.body.type === 'dm' && (e.author === id || e.body.to === id),
    )
    Promise.all(
      thread.map(async (e) => ({
        id: e.id,
        text: await decrypt(s.me, peer.box, e).catch(() => 'Couldn’t decrypt this message.'),
        mine: e.author === me,
      })),
    ).then((rows) => {
      if (live) load(rows)
    })
    return () => {
      live = false
    }
  }, [s, s.revision, id, me])
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [lines])
  if (!s.net.canMessage(me, id)) return <p>You’re no longer connected. Messages are unavailable.</p>
  return (
    <div className="stack">
      <Person id={id} detail="Encrypted conversation" />
      <small>Message addresses and times are public. Only you two can read the text.</small>
      <div className="bubbles" ref={list}>
        {lines.map((l) => (
          <p key={l.id} className={l.mine ? 'mine' : ''}>
            {l.text}
          </p>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          const f = e.currentTarget
          const text = String(new FormData(f).get('body')).trim()
          run(async () => {
            await s.message(id, text)
            f.reset()
          })
        }}
      >
        <input
          maxLength={2000}
          name="body"
          placeholder="Write a message…"
          required
          autoComplete="off"
        />
        <button className="primary" aria-label="Send message" disabled={busy}>
          <Send />
        </button>
      </form>
    </div>
  )
}
