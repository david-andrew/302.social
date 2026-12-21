import { answerRequest, readRequest } from 'llap/membership'
import { useState } from 'react'
import type { Identity } from 'llap/events'
import { Copy } from 'lucide-react'

export function Verify({ me }: { me: Identity }) {
  const [data, input] = useState(''),
    [reply, setReply] = useState(''),
    [error, fail] = useState(''),
    [copied, done] = useState(false)
  let target = ''
  try {
    target = readRequest(JSON.parse(data)).origin
  } catch {
    /* An incomplete paste is normal. */
  }
  async function answer() {
    try {
      if (!target) throw Error('Paste a current, complete request from the app you’re using.')
      setReply(JSON.stringify(await answerRequest(me, JSON.parse(data))))
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <div className="stack">
      <h2>Verify for another app</h2>
      {!reply ? (
        <>
          <p>
            Paste a request you started yourself. Check the address against the site you’re
            visiting. Anyone can put an address in a request.
          </p>
          <textarea
            placeholder="Paste verification request"
            rows={4}
            maxLength={1000}
            value={data}
            onChange={(e) => {
              input(e.target.value)
              fail('')
            }}
          />
          {target && (
            <div className="notice">
              <b>{target}</b>
              <p>
                Your response proves you control this public profile. That app can look up your
                links, posts and reports. It won’t receive your passphrase or private keys.
              </p>
            </div>
          )}
          <button className="primary" onClick={answer}>
            Create response
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      ) : (
        <>
          <p>
            Return this one-time response only to <b>{target}</b> in the session you started. Don’t
            send it to another person.
          </p>
          <textarea
            rows={6}
            aria-label="Verification response"
            readOnly
            value={reply}
            onFocus={(e) => e.target.select()}
          />
          <button
            className="primary"
            onClick={() =>
              navigator.clipboard.writeText(reply).then(
                () => done(true),
                () => fail('Select the response above and copy it manually.'),
              )
            }
          >
            <Copy />
            {copied ? 'Copied' : 'Copy response'}
          </button>
          {error && <p>{error}</p>}
        </>
      )}
    </div>
  )
}
