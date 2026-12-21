import { useState } from 'react'
import {
  Award,
  ChartNoAxesColumn,
  ArrowUpRight,
  ChevronRight,
  Flag,
  MessageCircle,
  QrCode,
  RefreshCw,
} from 'lucide-react'
import { Session } from '../session.ts'
import { useApp, format, Person, Face } from './common.tsx'
import { Post } from './Feed.tsx'
function Orbit() {
  const { s, me, paths, show } = useApp()
  const peers = [...paths.keys()].slice(1, 9)
  const pos = [
    [49, 40],
    [193, 23],
    [241, 87],
    [74, 131],
    [19, 99],
    [179, 137],
    [111, 14],
    [256, 35],
  ]
  const point = (id: string) => (id === me ? [140, 76] : pos[peers.indexOf(id)])
  return (
    <div className="orbit">
      <svg viewBox="0 0 280 155" aria-hidden>
        {[43, 75, 110, 145].map((r) => (
          <circle
            key={r}
            cx={140}
            cy={76}
            r={r}
            fill="none"
            stroke="#cde3da"
            strokeDasharray="3 4"
          />
        ))}
        {[
          [12, 65],
          [98, 24],
          [190, 106],
          [225, 130],
          [271, 62],
          [126, 140],
          [55, 81],
          [158, 12],
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i % 2 ? 3 : 4} fill={i % 3 ? '#8ecab4' : '#f4a283'} />
        ))}
        {peers.map((p) =>
          [...s.net.edges.get(p)!]
            .filter((t) => t === me || peers.indexOf(t) > peers.indexOf(p))
            .map((t) => (
              <line
                key={p + t}
                x1={point(p)[0]}
                y1={point(p)[1]}
                x2={point(t)[0]}
                y2={point(t)[1]}
                stroke={t === me ? '#77b19c' : '#a2c3b8'}
                strokeWidth="1.5"
                strokeDasharray={t === me ? '' : '4 3'}
              />
            )),
        )}
      </svg>
      {[me, ...peers].map((p, i) => (
        <button
          key={p}
          className={i ? 'orb' : 'orb self'}
          style={{ left: point(p)[0] / 2.8 + '%', top: point(p)[1] / 1.55 + '%' }}
          title={s.net.people.get(p)!.name}
          onClick={() => show({ kind: 'profile', id: p })}
        >
          <Face id={p} size={i === 0 ? 46 : i < 5 ? 33 : 25} />
        </button>
      ))}
    </div>
  )
}
export function NetworkCard() {
  const { s, me, paths, go, show } = useApp()
  const direct = s.net.edges.get(me)!.size
  const overdue = [...s.net.edges.get(me)!].filter((p) => due(s, p))
  return (
    <section className="panel networkCard">
      <button className="heading" onClick={() => go('My network')}>
        Your network <ArrowUpRight />
      </button>
      <Orbit />
      <div className="metrics">
        <button onClick={() => go('My network')}>
          <strong>{direct}</strong>Direct links
        </button>
        <button onClick={() => go('My network')}>
          <strong>{paths.size - 1}</strong>People in reach
        </button>
      </div>
      {!!overdue.length && (
        <button className="text" onClick={() => go('My network')}>
          <RefreshCw />
          Time to check in · {overdue.length}
        </button>
      )}
      {!direct && (
        <button className="text" onClick={() => show({ kind: 'link' })}>
          Make your first link <ChevronRight />
        </button>
      )}
    </section>
  )
}
export function People() {
  const { s, me, paths, show } = useApp()
  const [mode, filter] = useState('All')
  const direct = s.net.edges.get(me)!
  const members = [...paths.keys()].slice(1)
  const subjectIds = new Set([...s.net.reports.values()].map((r) => r.to))
  const flagged = [...subjectIds].filter(
    (id) => paths.has(id) && id !== me && s.net.concerns(me, id).total > 0,
  )
  const review = [...direct].filter((id) => due(s, id) || s.net.concerns(me, id).total > 0)
  const suggest = members
    .filter((id) => !direct.has(id) && s.net.gateways(me, id).length)
    .sort((a, b) => s.net.gateways(me, b).length - s.net.gateways(me, a).length)[0]
  const rechecked = [...direct].some((id) => s.net.renewed.has(me + '/' + id))
  const loops = members.filter((id) => !direct.has(id) && !s.net.gateways(me, id).length).length
  return (
    <>
      <div className="feedHead">
        <h1>My network</h1>
        <button className="primary" onClick={() => show({ kind: 'link' })}>
          <QrCode />
          Link up
        </button>
      </div>
      <div className="mobile">
        <NetworkCard />
      </div>
      <div className="panel stack">
        <h3>
          {direct.size
            ? 'You’ve met ' + direct.size + ' ' + (direct.size === 1 ? 'person' : 'people')
            : 'It starts with you'}
        </h3>
        <p>
          {members.length
            ? members.length +
              (members.length === 1 ? ' person is' : ' people are') +
              ' in reach.' +
              (loops
                ? ' ' +
                  loops +
                  (loops === 1 ? ' indirect connection has' : ' indirect connections have') +
                  ' more than one way back to you.'
                : '')
            : 'Open Link up on both devices when you meet a friend.'}
        </p>
        <button className="text" onClick={() => show({ kind: 'polls' })}>
          <ChartNoAxesColumn />
          Network polls
        </button>
        <small>
          Each link is a promise that two people met. A path doesn’t prove someone is unique, human,
          or safe.
        </small>
        {suggest && (
          <button className="notice" onClick={() => show({ kind: 'profile', id: suggest })}>
            Know {s.net.people.get(suggest)?.name}? Linking in person would give you a second route
            to them. <ArrowUpRight />
          </button>
        )}
        {flagged.map((id) => (
          <Person id={id} key={id} detail="Someone raised a concern">
            <button className="text" onClick={() => show({ kind: 'profile', id })}>
              Review
            </button>
          </Person>
        ))}
        {!!review.length && (
          <button className="text" onClick={() => filter('Check in')}>
            <RefreshCw /> Check in with {review.length} {review.length === 1 ? 'person' : 'people'}
          </button>
        )}
      </div>
      <details className="panel milestones">
        <summary>
          <Award />
          Your milestones
          <span>{[direct.size > 0, loops > 0, rechecked].filter(Boolean).length} of 3</span>
        </summary>
        <p>{direct.size ? '✓' : '○'} First hello · Meet one person</p>
        <p>{loops ? '✓' : '○'} Full circle · Reach someone indirectly along two separate paths</p>
        <p>{rechecked ? '✓' : '○'} Still in touch · Confirm a link again in person</p>
        <small>
          Private progress. There’s no deadline or leaderboard. Only confirm people you’ve actually
          met.
        </small>
      </details>
      <div className="tabs">
        {['All', 'Direct', 'Check in', 'Blocked'].map((m) => (
          <button className={m === mode ? 'selected' : ''} key={m} onClick={() => filter(m)}>
            {m}
          </button>
        ))}
      </div>
      <div className="panel stack">
        {mode === 'Check in' && (
          <small>
            A gentle reminder after 90 days or when someone raises a concern. Take your time.
            Nothing expires.
          </small>
        )}
        {(() => {
          const ids =
            mode === 'All'
              ? members
              : mode === 'Direct'
                ? [...direct]
                : mode === 'Check in'
                  ? review
                  : [...s.net.people.keys()].filter((id) => s.net.blocks.has(me + '/' + id))
          return ids.length ? (
            ids.map((id) => (
              <Person
                key={id}
                id={id}
                detail={
                  mode === 'Blocked'
                    ? 'Blocked'
                    : mode === 'Check in'
                      ? due(s, id)
                        ? 'Last checked over 90 days ago'
                        : 'Review a concern'
                      : undefined
                }
              >
                <button
                  className="icon"
                  aria-label="Open profile"
                  onClick={() => show({ kind: 'profile', id })}
                >
                  <ChevronRight />
                </button>
              </Person>
            ))
          ) : (
            <p>No people here yet.</p>
          )
        })()}
      </div>
    </>
  )
}
function due(s: Session, id: string) {
  return (s.net.checked.get(s.me.id + '/' + id) ?? Date.now()) < Date.now() - 90 * 86400000
}
export function Profile({ id }: { id: string }) {
  const { s, me, show, paths, run, posts, close, notify } = useApp()
  const who = s.net.people.get(id)!,
    path = paths.get(id),
    self = id === me,
    blocked = s.net.blocks.has(me + '/' + id)
  const direct = path?.length === 2
  const { sources, branches, total } = s.net.concerns(me, id)
  const mine = posts.filter((p) => p.author === id)
  const gateway = s.net.gateways(me, id)
  const without = direct ? s.net.paths(me, id) : null
  const downstream = direct
    ? [...paths.keys()].filter(
        (p) => p !== id && p !== me && !without!.has(p) && s.net.concerns(me, p).total > 0,
      )
    : []
  const [limit, more] = useState(4)
  if (!path && !blocked) return <p>You no longer have a path to this person.</p>
  return (
    <div className="profile">
      <section className="stack panel">
        <Face id={id} size={70} />
        <h2>{who.name}</h2>
        {who.bio && <p>{who.bio}</p>}
        <small>Profile code · {format(who.code)}</small>
        {self ? (
          <div className="row">
            <button className="secondary" onClick={() => show({ kind: 'edit' })}>
              Edit profile
            </button>
            <button className="secondary" onClick={() => show({ kind: 'settings' })}>
              Settings
            </button>
          </div>
        ) : blocked ? (
          <button
            className="secondary"
            onClick={() =>
              run(async () => {
                await s.send({ type: 'cut', to: id, block: false })
                close()
                notify('Unblocked. Link again in person to reconnect.')
              })
            }
          >
            Unblock
          </button>
        ) : (
          <>
            <div className="row">
              <button
                className="primary"
                disabled={!s.net.canMessage(me, id)}
                onClick={() => show({ kind: 'chat', id })}
              >
                <MessageCircle />
                Message
              </button>
              <button className="secondary" onClick={() => s.toggle('following', id)}>
                {s.following.has(id) ? 'Unfollow' : 'Follow'}
              </button>
            </div>
            <div className="notice">
              <b>{direct ? 'You linked in person' : 'How you’re connected'}</b>
              <p>{path?.map((p) => (p === me ? 'You' : s.net.people.get(p)?.name)).join(' → ')}</p>
              {direct ? (
                <small>
                  Last confirmed {new Date(s.net.checked.get(me + '/' + id)!).toLocaleDateString()}.{' '}
                  {due(s, id) ? 'It’s a good time to check again.' : ''}
                </small>
              ) : (
                <small>
                  {gateway.length
                    ? 'Every path goes through ' +
                      gateway.map((p) => s.net.people.get(p)?.name).join(', ') +
                      '.'
                    : 'There are multiple routes to this person.'}{' '}
                  A path doesn’t guarantee identity or good behavior.
                </small>
              )}
            </div>
            <button className="text" onClick={() => show({ kind: 'link' })}>
              <QrCode />
              {direct ? 'Confirm again in person' : 'Link directly in person'}
            </button>
            {!!sources.length && (
              <div className="warning">
                <b>Concerns to review</b>
                <p>
                  {branches} distinct first {branches === 1 ? 'link' : 'links'} · {total.toFixed(2)}{' '}
                  weighted signal
                </p>
                {sources.map((r) => (
                  <small key={r.author}>
                    {s.net.people.get(r.author)?.name} · {r.reason} ·{' '}
                    {r.weight === 0
                      ? 'only reachable through this person'
                      : r.weight === 1
                        ? 'close to you'
                        : 'further away'}
                  </small>
                ))}
                <small>
                  Claims can be wrong. We count only the strongest report per first link, halving
                  weight each step further away.
                </small>
              </div>
            )}
            {!!downstream.length && (
              <div className="warning">
                This is your only route to {downstream.length} flagged{' '}
                {downstream.length === 1 ? 'person' : 'people'}. Ask about those connections before
                drawing conclusions.
                {downstream.map((p) => (
                  <Person key={p} id={p} />
                ))}
              </div>
            )}
            <div className="row">
              <button className="subtle" onClick={() => show({ kind: 'report', id })}>
                <Flag />
                {s.net.reports.has(me + '/' + id) ? 'Review report' : 'Report'}
              </button>
              <button className="subtle" onClick={() => show({ kind: 'cut', id })}>
                {direct ? 'Unlink or block' : 'Block'}
              </button>
            </div>
          </>
        )}
      </section>
      {!blocked && mine.slice(0, limit).map((post) => <Post key={post.id} post={post} />)}
      {!blocked && mine.length > limit && (
        <button className="secondary" onClick={() => more(limit + 4)}>
          Show older posts
        </button>
      )}
    </div>
  )
}
