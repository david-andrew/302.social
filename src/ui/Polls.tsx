import { useState } from 'react'
import { extension } from 'llap/extensions'
import { ChartNoAxesColumn, Check, Plus } from 'lucide-react'
import type { Session } from '../session.ts'

type Data = { question: string; choices: string[] } | { poll: string; choice: number }
const polls = extension<Data>('social.302.polls.v1', (raw) => {
  if (raw && typeof raw === 'object') {
    if (
      'question' in raw &&
      typeof raw.question === 'string' &&
      raw.question.trim() &&
      raw.question.length <= 180 &&
      'choices' in raw &&
      Array.isArray(raw.choices) &&
      raw.choices.length >= 2 &&
      raw.choices.length <= 4 &&
      raw.choices.every((x) => typeof x === 'string' && x.trim() && x.length <= 60) &&
      new Set(raw.choices).size === raw.choices.length
    )
      return { question: raw.question, choices: raw.choices }
    if (
      'poll' in raw &&
      typeof raw.poll === 'string' &&
      raw.poll.length === 43 &&
      'choice' in raw &&
      typeof raw.choice === 'number' &&
      Number.isInteger(raw.choice)
    )
      return { poll: raw.poll, choice: raw.choice }
  }
  throw Error('Add a question and at least two different options.')
})
export function Polls({
  s,
  run,
  busy,
}: {
  s: Session
  run: (f: () => Promise<unknown>) => Promise<void>
  busy: boolean
}) {
  const [adding, create] = useState(false),
    [limit, more] = useState(5)
  const records = polls.read(s.net, s.me.id)
  const items = records.filter((r) => 'question' in r.value).reverse()
  if (adding)
    return (
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const question = String(data.get('question')).trim(),
            choices = data
              .getAll('choices')
              .map((x) => String(x).trim())
              .filter(Boolean)
          run(async () => {
            await s.send(polls.event({ question, choices }))
            create(false)
          })
        }}
      >
        <h2>Ask your network</h2>
        <input name="question" maxLength={180} placeholder="Your question" required />
        {[1, 2, 3, 4].map((n) => (
          <input
            key={n}
            name="choices"
            maxLength={60}
            required={n <= 2}
            placeholder={'Option ' + n + (n > 2 ? ' (optional)' : '')}
          />
        ))}
        <small>
          Questions, answers and votes are public. This poll will appear in Polls for people
          connected to you.
        </small>
        <button className="primary" disabled={busy}>
          Publish poll
        </button>
        <button type="button" onClick={() => create(false)}>
          Cancel
        </button>
      </form>
    )
  return (
    <div className="stack">
      <h2>Network polls</h2>
      <p>
        Anyone in reach can vote. Each profile gets one public choice per poll and can change it
        later.
      </p>
      <button className="secondary" onClick={() => create(true)}>
        <Plus />
        New poll
      </button>
      {!items.length && <small>No polls yet. Try asking where to meet this weekend.</small>}
      {items.slice(0, limit).map(({ id, author, value }) => {
        if (!('question' in value)) return null
        const votes = new Map<string, number>()
        for (const r of records)
          if (
            'poll' in r.value &&
            r.value.poll === id &&
            r.value.choice >= 0 &&
            r.value.choice < value.choices.length
          )
            votes.set(r.author, r.value.choice)
        return (
          <section className="stack panel" key={id}>
            <small>
              {s.net.people.get(author)?.name} · {votes.size} votes
            </small>
            <h3>{value.question}</h3>
            {value.choices.map((c, i) => (
              <button
                key={c}
                disabled={busy}
                aria-pressed={votes.get(s.me.id) === i}
                className="secondary poll"
                onClick={() => run(() => s.send(polls.event({ poll: id, choice: i })))}
              >
                {votes.get(s.me.id) === i && <Check />}
                {c} · {[...votes.values()].filter((v) => v === i).length}
              </button>
            ))}
          </section>
        )
      })}
      {items.length > limit && <button onClick={() => more(limit + 5)}>Show older polls</button>}
      <small>
        <ChartNoAxesColumn size={14} /> Polls run as an extension. Only signed data travels between
        people.
      </small>
    </div>
  )
}
