import { useState, type ReactNode } from 'react'
import {
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  Ellipsis,
  Flag,
  Hash,
  Heart,
  ImagePlus,
  Link2,
  MapPin,
  MessageCircle,
  Plus,
  QrCode,
  Trash2,
  UserRound,
  X,
  UsersRound,
  ArrowUp,
  ArrowDown,
  Clock3,
} from 'lucide-react'
import { Session } from '../session.ts'
import { type SignedEvent } from 'llap/events'
import { useApp, age, Person, Face } from './common.tsx'
export function Topics() {
  const { posts, search } = useApp()
  const topics = new Map<string, number>()
  for (const { body: b } of posts)
    if (b.type === 'post' && b.topic) topics.set(b.topic, (topics.get(b.topic) ?? 0) + 1)
  if (!topics.size) return null
  return (
    <section className="panel topics">
      <h3>Topics in your network</h3>
      {[...topics]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, count]) => (
          <button key={name} onClick={() => search('#' + name)}>
            <span>
              <Hash />
              {name}
            </span>
            <small>
              {count} post{count === 1 ? '' : 's'}
            </small>
          </button>
        ))}
    </section>
  )
}
export function Feed({ query, saved }: { query: string; saved: boolean }) {
  const { s, me, paths, posts, show, search } = useApp()
  const [following, follow] = useState(false),
    [page, advance] = useState(0),
    [direct, setDirect] = useState(false)
  const q = query.toLowerCase().trim()
  const list = posts.filter(({ author, body: b, id }) => {
    if (
      b.type !== 'post' ||
      (saved && !s.saved.has(id)) ||
      (following && !s.following.has(author)) ||
      (direct && paths.get(author)!.length > 2)
    )
      return false
    return q.startsWith('#')
      ? b.topic.toLowerCase().startsWith(q.slice(1))
      : [s.net.people.get(author)!.name, b.text, b.topic, b.place].some((t) =>
          t.toLowerCase().includes(q),
        )
  })
  const matches = q
    ? [...paths.keys()].filter((id) => s.net.people.get(id)!.name.toLowerCase().includes(q))
    : []
  const current = Math.min(page, Math.max(0, Math.ceil(list.length / 6) - 1))
  const write = () => show({ kind: 'write' })
  const next = (n: number) => {
    advance(n)
    window.scrollTo(0, 0)
  }
  return (
    <>
      {saved ? (
        <h1>Saved posts</h1>
      ) : query ? (
        <>
          <div className="feedHead">
            <h1>Search results</h1>
            <button className="text" onClick={() => search('')}>
              Clear <X />
            </button>
          </div>
          {!!matches.length && (
            <section className="panel stack">
              {matches.map((id) => (
                <Person key={id} id={id} />
              ))}
            </section>
          )}
        </>
      ) : (
        <>
          <div className="feedHead">
            <h1>Your feed</h1>
            <label className="sort">
              <Clock3 />
              {direct ? 'Direct links' : 'Latest'}
              <ChevronDown />
              <select
                value={direct ? 'direct' : 'all'}
                aria-label="Feed view"
                onChange={(e) => {
                  setDirect(e.target.value === 'direct')
                  advance(0)
                }}
              >
                <option value="all">Latest</option>
                <option value="direct">Direct links only</option>
              </select>
            </label>
          </div>
          <div className="panel composer">
            <Face id={me} />
            <button onClick={write}>What’s on your mind?</button>
            <button className="icon" aria-label="Post a photo" onClick={write}>
              <ImagePlus />
            </button>
            <button className="icon" aria-label="Share a place" onClick={write}>
              <MapPin />
            </button>
          </div>
          <div className="tabs">
            {['My network', 'Following'].map((name, i) => (
              <button
                className={following === !!i ? 'selected' : ''}
                key={name}
                onClick={() => {
                  follow(!!i)
                  advance(0)
                }}
              >
                {name}
              </button>
            ))}
          </div>
        </>
      )}
      {!list.length && (
        <section className="panel empty">
          <UsersRound />
          <h2>
            {saved
              ? 'Keep something for later'
              : q
                ? 'No matching posts'
                : following
                  ? 'Follow people you enjoy'
                  : direct
                    ? 'No posts from direct links'
                    : 'Your network starts with you'}
          </h2>
          <p>
            {saved
              ? 'Use the bookmark on a post to save it on this device.'
              : q
                ? 'Try a person, place, or #topic.'
                : following
                  ? 'Open a profile and choose Follow. Their posts will appear here.'
                  : 'Meet someone in person. When you both confirm, you can see each other’s posts and meet the people they know.'}
          </p>
          {!saved && !q && (
            <button className="primary" onClick={() => show({ kind: 'link' })}>
              <QrCode />
              Link up in person
            </button>
          )}
        </section>
      )}
      {list.slice(current * 6, current * 6 + 6).map((p) => (
        <Post key={p.id} post={p} />
      ))}
      {!!list.length && (
        <div className="pager">
          {current > 0 && (
            <button className="secondary" onClick={() => next(current - 1)}>
              Newer
            </button>
          )}
          {list.length > 6 * (current + 1) ? (
            <>
              <small>
                Page {current + 1} of {Math.ceil(list.length / 6)}
              </small>
              <button className="secondary" onClick={() => next(current + 1)}>
                Older posts
              </button>
            </>
          ) : (
            <small>✓ You’re all caught up.</small>
          )}
        </div>
      )}
    </>
  )
}
function tally(s: Session, paths: Map<string, string[]>, id: string) {
  let score = 0
  for (const user of paths.keys()) score += s.net.votes.get(user + '/' + id) ?? 0
  return score
}
export function Post({ post, expanded = false }: { post: SignedEvent; expanded?: boolean }) {
  const { s, paths, me, show, search, run, notify } = useApp()
  const { author, id, time, body: b } = post
  const [menu, more] = useState(false)
  if (b.type !== 'post' || s.net.removed.has(id) || !paths.has(author))
    return <p>This post is no longer available.</p>
  const person = s.net.people.get(author)!,
    d = paths.get(author)!.length - 1
  const img = s.demo?.art.get(id) ?? b.image
  const liked = s.net.votes.get(me + '/' + id) === 1,
    bookmarked = s.saved.has(id)
  const count = descendants(s, paths, id).length
  const profile = () => show({ kind: 'profile', id: author })
  const thread = () => show({ kind: 'post', id })
  return (
    <article className={expanded ? 'post' : 'panel post'}>
      <div className="byline">
        <button onClick={profile}>
          <Face id={author} size={43} />
        </button>
        <div>
          <div className="row">
            <button className="author" onClick={profile}>
              {person.name}
            </button>
            <span>·</span>
            <time title={new Date(time).toLocaleString()}>{age(time)}</time>
          </div>
          <button className="distance" onClick={profile}>
            <Link2 />
            {d === 1 ? 'Direct link' : d ? d + ' links away' : 'You'}
          </button>
        </div>
        <button className="icon more" aria-label="Post options" onClick={() => more(!menu)}>
          <Ellipsis />
        </button>
        {menu && (
          <div className="pop">
            <button
              onClick={() => {
                more(false)
                profile()
              }}
            >
              <UserRound />
              View profile
            </button>
            {author !== me ? (
              <>
                <button
                  onClick={() => {
                    s.toggle('following', author)
                    more(false)
                  }}
                >
                  <Plus />
                  {s.following.has(author) ? 'Unfollow' : 'Follow'}
                </button>
                <button
                  onClick={() => {
                    more(false)
                    show({ kind: 'report', id: author })
                  }}
                >
                  <Flag />
                  Report person
                </button>
              </>
            ) : (
              <button
                onClick={() => {
                  more(false)
                  show({ kind: 'confirmRemove', id })
                }}
              >
                <Trash2 />
                Remove post
              </button>
            )}
          </div>
        )}
      </div>
      <p className="postText" onClick={expanded ? undefined : thread}>
        {b.text}
      </p>
      {img && (
        <button
          className="picture"
          aria-label="View photo"
          onClick={() => show({ kind: 'photo', src: img, alt: b.alt ?? '' })}
        >
          <img src={img} alt={b.alt ?? ''} />
        </button>
      )}
      {(b.place || b.topic) && (
        <div className="tags">
          {b.place && (
            <button onClick={() => search(b.place)}>
              <MapPin />
              {b.place}
            </button>
          )}
          {b.topic && (
            <button onClick={() => search('#' + b.topic)}>
              <Hash />
              {b.topic}
            </button>
          )}
        </div>
      )}
      <div className="postActions">
        <button
          aria-label={liked ? 'Unlike' : 'Like'}
          aria-pressed={liked}
          className={liked ? 'liked' : ''}
          onClick={() => run(() => s.send({ type: 'vote', parent: id, value: liked ? 0 : 1 }))}
        >
          <Heart fill={liked ? 'currentColor' : 'none'} />
          {tally(s, paths, id)}
        </button>
        {!expanded && (
          <button onClick={thread} aria-label={'Open ' + count + ' replies'}>
            <MessageCircle />
            {count}
          </button>
        )}
        <button
          aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark'}
          className={bookmarked ? 'marked' : ''}
          onClick={() => {
            s.toggle('saved', id)
            notify(bookmarked ? 'Removed from saved' : 'Saved on this device')
          }}
        >
          {bookmarked ? <BookmarkCheck /> : <Bookmark />}
        </button>
      </div>
    </article>
  )
}
function descendants(s: Session, paths: Map<string, string[]>, id: string) {
  const seen = new Set([id]),
    out: SignedEvent[] = []
  for (const e of s.net.events.values())
    if (e.body.type === 'reply' && seen.has(e.body.parent) && paths.has(e.author)) {
      seen.add(e.id)
      out.push(e)
    }
  return out
}
export function Thread({ id }: { id: string }) {
  const { s, me, paths, show, run, busy } = useApp()
  const [parent, reply] = useState(id),
    [recent, sort] = useState(false),
    [collapsed, fold] = useState(new Set<string>())
  const post = s.net.events.get(id)
  if (!post || s.net.removed.has(id) || !paths.has(post.author))
    return <p>This post is unavailable.</p>
  const comments = descendants(s, paths, id)
  function branch(root: string, level = 0): ReactNode {
    return comments
      .filter((e) => e.body.type === 'reply' && e.body.parent === root)
      .sort((a, b) =>
        recent ? b.time - a.time : tally(s, paths, b.id) - tally(s, paths, a.id) || a.time - b.time,
      )
      .map(({ id: key, author, body: b, time }) => {
        const voted = s.net.votes.get(me + '/' + key),
          hidden = collapsed.has(key)
        const vote = (v: 1 | -1) =>
          run(() => s.send({ type: 'vote', parent: key, value: voted === v ? 0 : v }))
        return (
          <div className={'comment ' + (level && level < 5 ? 'indent' : '')} key={key}>
            <div className="row">
              <button className="row author" onClick={() => show({ kind: 'profile', id: author })}>
                <Face id={author} size={26} />
                {s.net.people.get(author)!.name}
              </button>
              <small>{age(time)}</small>
              <button
                className="push"
                aria-label={hidden ? 'Expand replies' : 'Collapse replies'}
                onClick={() => {
                  const c = new Set(collapsed)
                  if (hidden) c.delete(key)
                  else c.add(key)
                  fold(c)
                }}
              >
                {hidden ? '+' : '−'}
              </button>
            </div>
            {!hidden && (
              <>
                {s.net.removed.has(key) ? (
                  <p>Reply removed</p>
                ) : (
                  <>
                    <p>{b.type === 'reply' && b.text}</p>
                    <div className="row ratings">
                      <button
                        aria-label="Upvote"
                        aria-pressed={voted === 1}
                        onClick={() => vote(1)}
                      >
                        <ArrowUp />
                      </button>
                      {tally(s, paths, key)}
                      <button
                        aria-label="Downvote"
                        aria-pressed={voted === -1}
                        onClick={() => vote(-1)}
                      >
                        <ArrowDown />
                      </button>
                      <button
                        onClick={() => {
                          reply(key)
                          document.querySelector<HTMLInputElement>('#reply')?.focus()
                        }}
                      >
                        Reply
                      </button>
                      {author === me && (
                        <button onClick={() => show({ kind: 'confirmRemove', id: key })}>
                          Remove
                        </button>
                      )}
                    </div>
                  </>
                )}
                {branch(key, level + 1)}
              </>
            )}
          </div>
        )
      })
  }
  return (
    <div className="stack thread">
      <Post post={post} expanded />
      <div className="row">
        <h3>Replies · {comments.length}</h3>
        <button className="push text" onClick={() => sort(!recent)}>
          {recent ? 'Newest' : 'Top rated'} <ChevronDown />
        </button>
      </div>
      {parent !== id && (
        <button className="text" onClick={() => reply(id)}>
          Replying to {s.net.people.get(s.net.events.get(parent)!.author)?.name} <X />
        </button>
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          run(async () => {
            await s.send({
              type: 'reply',
              parent,
              text: String(new FormData(form).get('reply')).trim(),
            })
            form.reset()
            reply(id)
          })
        }}
      >
        <input
          name="reply"
          id="reply"
          maxLength={2000}
          placeholder="Write a public reply…"
          required
        />
        <button className="primary" disabled={busy}>
          Send
        </button>
      </form>
      <div>{branch(id)}</div>
    </div>
  )
}

export function Compose() {
  const { s, me, run, busy, close, go, notify } = useApp()
  const [photo, image] = useState<string>(),
    [processing, working] = useState(false)
  const [text, write] = useState('')
  async function load(f: File) {
    if (f.size > 15000000) throw Error('Choose an image under 15 MB.')
    working(true)
    try {
      const pic = await createImageBitmap(f)
      const canvas = document.createElement('canvas')
      const ratio = Math.min(1, 1280 / Math.max(pic.width, pic.height))
      canvas.width = Math.max(1, pic.width * ratio)
      canvas.height = Math.max(1, pic.height * ratio)
      canvas.getContext('2d')!.drawImage(pic, 0, 0, canvas.width, canvas.height)
      pic.close()
      for (const quality of [0.86, 0.72, 0.55, 0.35]) {
        const src = canvas.toDataURL('image/jpeg', quality)
        if (src.length < 420000) {
          image(src)
          return
        }
      }
      throw Error('That photo is too detailed. Try a smaller version.')
    } finally {
      working(false)
    }
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        run(async () => {
          await s.send({
            type: 'post',
            text: text.trim(),
            topic: String(f.get('topic')).trim().replace(/^#+/, ''),
            place: String(f.get('place')).trim(),
            ...(photo ? { image: photo, alt: String(f.get('alt')).trim() } : {}),
          })
          close()
          go('Home')
          notify(s.demo ? 'Posted to the sample network' : 'Posted to your network')
        })
      }}
    >
      <h2>New post</h2>
      <Person id={me} detail={s.demo ? 'Sample network only' : 'Public · Anyone can copy this'} />
      <textarea
        autoFocus
        rows={5}
        maxLength={4000}
        value={text}
        onChange={(e) => write(e.target.value)}
        placeholder="What’s on your mind?"
        required
      />
      {photo ? (
        <>
          <img className="preview" src={photo} alt="Selected upload" />
          <input placeholder="Describe your photo for screen readers" maxLength={200} name="alt" />
          <button type="button" onClick={() => image(undefined)}>
            Remove photo
          </button>
        </>
      ) : (
        <label className="secondary file">
          <ImagePlus />
          Add a photo
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) run(() => load(f))
            }}
          />
        </label>
      )}
      <label className="field">
        <Hash />
        <input name="topic" maxLength={40} placeholder="Topic (optional)" />
      </label>
      <label className="field">
        <MapPin />
        <input name="place" maxLength={80} placeholder="Place (optional)" />
      </label>
      <button className="primary" disabled={busy || processing || !text.trim()}>
        Post
      </button>
    </form>
  )
}
