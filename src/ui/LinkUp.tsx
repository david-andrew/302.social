import { useState, useRef, useEffect } from 'react'
import { Copy, Link2 } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { qrText } from 'llap/events'
import { Camera } from './Camera.tsx'
import { useApp, format, Person, Face } from './common.tsx'
export function LinkUp() {
  const { s, me, show, run, close, busy, notify } = useApp()
  const [input, type] = useState(''),
    [target, choose] = useState(''),
    [info, say] = useState(''),
    [done, finish] = useState(false)
  const { net } = s
  const code = net.people.get(me)!.code
  const clean = input.replace(/[\s-]/g, '').toUpperCase()
  const peer = net.people.get(target)
  const mine = !!net.pending(me, target),
    theirs = !!net.pending(target, me),
    linked = net.edges.get(me)!.has(target)
  const previous = useRef<number | undefined>(undefined)
  const incoming = [...net.people.keys()].filter((id) => net.pending(id, me))
  const outgoing = [...net.people.keys()].filter((id) => net.pending(me, id))
  function pick(id?: string) {
    if (!id) {
      say(
        'No match yet. Check the code, make sure both devices are online, and try again. If you use different sites, they need to share updates.',
      )
      return
    }
    if (id === me) {
      say('That’s your own code. Use the one on their screen.')
      return
    }
    if (net.blocked(me, id)) {
      say('This link is blocked.')
      return
    }
    previous.current = net.checked.get(me + '/' + id)
    choose(id)
    say('')
  }
  useEffect(() => {
    finish(!!(target && linked && net.checked.get(me + '/' + target) !== previous.current))
  }, [target, linked, net, me, s.revision])
  if (peer) {
    const demoKey = s.demo?.keys.find((k) => k.id === target)
    return (
      <div className="stack">
        <h2>
          {done
            ? 'You’re linked!'
            : mine
              ? 'One more step'
              : theirs
                ? 'Your turn to confirm'
                : 'Is this who you met?'}
        </h2>
        <div className="row">
          <Face id={me} size={56} />
          <Link2 />
          <Face id={target} size={56} />
        </div>
        <h3>{peer.name}</h3>
        <code>{format(peer.code)}</code>
        {done ? (
          <>
            <p>
              You can now message each other. Open their profile to see how your networks connect.
            </p>
            <button
              className="primary"
              onClick={() => {
                close()
                show({ kind: 'profile', id: target })
              }}
            >
              View profile
            </button>
          </>
        ) : (
          <>
            <div className="notice">
              <p>
                {mine ? '✓' : '○'} You {mine ? 'confirmed' : 'haven’t confirmed'}
              </p>
              <p>
                {theirs ? '✓' : '○'} {peer.name} {theirs ? 'confirmed' : 'hasn’t confirmed'}
              </p>
            </div>
            {!mine ? (
              <>
                <p>
                  Compare the full code above with their screen. Only confirm if you’re together in
                  person. Your link will be public.
                </p>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => run(() => s.meet(target))}
                >
                  We’re together · Confirm
                </button>
              </>
            ) : (
              <>
                <p>Ask {peer.name} to scan your code and confirm within 10 minutes.</p>
                <MyCode code={code} id={me} />
                {demoKey && (
                  <button className="primary" onClick={() => run(() => s.meet(me, demoKey))}>
                    Simulate their confirmation
                  </button>
                )}
                <button
                  className="text"
                  onClick={() =>
                    run(async () => {
                      if (linked) {
                        close()
                        notify('The check will expire in 10 minutes.')
                        return
                      }
                      await s.send({ type: 'cut', to: target, block: false })
                      close()
                      notify('Pending link withdrawn')
                    })
                  }
                >
                  {linked ? 'Finish later' : 'Cancel pending link'}
                </button>
              </>
            )}
            <button
              onClick={() => {
                choose('')
                type('')
              }}
            >
              Back to codes
            </button>
          </>
        )}
      </div>
    )
  }
  return (
    <div className="stack">
      <h2>Link up in person</h2>
      {s.demo ? (
        <>
          <p>
            Try both sides of a link with Leila in this sample. No real connection will be made.
          </p>
          <button className="primary" onClick={() => pick(s.demo!.keys[3].id)}>
            Try a sample link
          </button>
          <button className="secondary" onClick={() => show({ kind: 'start' })}>
            Start my network
          </button>
        </>
      ) : (
        <>
          <p>
            Open Link up on both devices. Scan each other’s square or enter the code underneath.
            Either of you can go first.
          </p>
          <div className="codes">
            <MyCode code={code} id={me} />
            <div>
              <Camera read={(v) => pick(net.people.has(v) ? v : undefined)} />
              <small>Scan their square</small>
            </div>
          </div>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              const matches = [...net.people.values()].filter((p) => p.code === clean)
              pick(matches.length === 1 ? matches[0].id : undefined)
            }}
          >
            <input
              aria-label="Their code"
              placeholder="Their code"
              autoCapitalize="characters"
              value={input}
              onChange={(e) => type(e.target.value)}
            />
            <button className="secondary" disabled={!clean}>
              Check
            </button>
          </form>
          {info && <p role="alert">{info}</p>}
          {[...new Set([...incoming, ...outgoing])].map((id) => (
            <Person
              id={id}
              key={id}
              detail={
                incoming.includes(id) ? 'They confirmed · Check their code' : 'Waiting for them'
              }
            >
              <button className="text" onClick={() => pick(id)}>
                Review
              </button>
            </Person>
          ))}
          <small>
            Names can be copied. Compare codes in person, even if you recognize the name. A link
            records what you both confirm.
          </small>
        </>
      )}
    </div>
  )
}
function MyCode({ code, id }: { code: string; id: string }) {
  const { notify, run } = useApp()
  return (
    <div className="myCode">
      <QRCodeSVG value={qrText(id)} level="M" marginSize={2} size={166} />
      <button
        className="text"
        onClick={() =>
          run(async () => {
            await navigator.clipboard.writeText(code)
            notify('Your code is copied')
          })
        }
      >
        <Copy />
        Your code
      </button>
      <code>{format(code)}</code>
    </div>
  )
}
