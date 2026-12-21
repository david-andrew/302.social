import { Polls } from './Polls.tsx'
import { Verify } from './Verify.tsx'
import { useState, type FormEvent } from 'react'
import {
  ChartNoAxesColumn,
  ArrowUpRight,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  ShieldCheck,
  Download,
  Unlink,
  LogOut,
  ShieldBan,
} from 'lucide-react'
import { Session } from '../session.ts'
import { backup, forget, enablePasskey, type Vault } from '../vault.ts'
import { reasons } from 'llap/events'
import { type Open, type Modal, useApp, errorText, Logo, Person } from './common.tsx'
export function Account({ vault, open }: { vault?: Vault; open: Open }) {
  const [restore, setRestore] = useState<Vault>(),
    [error, fail] = useState(''),
    [busy, setBusy] = useState(false),
    [visible, reveal] = useState(false),
    [reset, setReset] = useState(false)
  const target = vault ?? restore
  async function submit(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault()
    if (busy) return
    setBusy(true)
    fail('')
    try {
      const data = e ? new FormData(e.currentTarget) : null
      const pw = data?.get('password')?.toString()
      open(
        target
          ? await Session.resume(target, pw)
          : await Session.create(String(data?.get('name')).trim(), pw!),
      )
    } catch (err) {
      fail(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      <h2>{vault ? 'Welcome back' : restore ? 'Restore your network' : 'Start your network'}</h2>
      {vault ? (
        <p>Unlock this profile on this device.</p>
      ) : restore ? (
        <p>Use the passphrase you chose when making this backup.</p>
      ) : (
        <>
          <p>
            Meet someone in person and confirm each other to join your networks. This is an early
            pilot. Use a nickname and avoid sensitive details.
          </p>
          <label>
            Your name
            <input
              required
              name="name"
              autoComplete="nickname"
              maxLength={48}
              placeholder="A name friends will recognize"
            />
          </label>
        </>
      )}
      <label>
        {target ? 'Passphrase' : 'Choose a passphrase'}
        <span className="field">
          <input
            name="password"
            autoComplete={target ? 'current-password' : 'new-password'}
            type={visible ? 'text' : 'password'}
            required
            minLength={12}
            placeholder={target ? 'Your passphrase' : 'At least 12 characters'}
          />
          <button
            type="button"
            aria-label="Show or hide passphrase"
            onClick={() => reveal(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        </span>
      </label>
      {!target && (
        <>
          <small>
            Save it in a password manager. We can’t reset it. You’ll also need a backup file if you
            lose this device.
          </small>
          <label className="consent">
            <input required type="checkbox" />I understand my profile, links, posts, reactions,
            reports and message addresses are public and can be copied. Only message contents are
            encrypted.
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? 'Opening…' : target ? 'Unlock' : 'Create my network'}
      </button>
      {target?.passkey && (
        <button type="button" className="secondary" disabled={busy} onClick={() => submit()}>
          <Fingerprint />
          Unlock with a passkey
        </button>
      )}
      {!vault &&
        (restore ? (
          <button type="button" onClick={() => setRestore(undefined)}>
            Back to sign up
          </button>
        ) : (
          <label className="file secondary">
            Restore from a backup
            <input
              type="file"
              accept=".302backup,application/json"
              onChange={async (e) => {
                try {
                  const f = e.target.files?.[0]
                  if (!f) return
                  if (f.size > 10000) throw Error()
                  const v = JSON.parse(await f.text())
                  if (!v.password || v.version !== 1) throw Error()
                  setRestore(v)
                  fail('')
                } catch {
                  fail('Choose a 302.social backup file.')
                }
              }}
            />
          </label>
        ))}
      {vault &&
        (reset ? (
          <>
            <p>
              This removes your local keys. Without a backup you’ll need a new profile. Ask your
              contacts to unlink the old one.
            </p>
            <button
              type="button"
              className="danger secondary"
              onClick={async () => {
                await forget()
                location.reload()
              }}
            >
              Remove this profile from this device
            </button>
          </>
        ) : (
          <button type="button" className="text" onClick={() => setReset(true)}>
            Can’t unlock this profile?
          </button>
        ))}
    </form>
  )
}

export function More({ modal: m }: { modal: Modal }) {
  const { s, me, show, close, run, back, notify, busy, go, paths } = useApp()
  const user = s.net.people.get(me)!
  if (m.kind === 'polls') return <Polls s={s} run={run} busy={busy} />
  if (m.kind === 'verify') return <Verify me={s.me} />
  if (m.kind === 'edit')
    return (
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          run(async () => {
            await s.send({
              type: 'profile',
              name: String(f.get('name')).trim(),
              bio: String(f.get('bio')).trim(),
              box: user.box,
            })
            back()
            notify('Profile updated')
          })
        }}
      >
        <h2>Edit profile</h2>
        <label>
          Name
          <input required maxLength={48} name="name" defaultValue={user.name} />
        </label>
        <label>
          About you
          <textarea maxLength={240} rows={4} name="bio" defaultValue={user.bio} />
        </label>
        <small>Public · Previous versions can still be read on the network.</small>
        <button disabled={busy} className="primary">
          Save changes
        </button>
      </form>
    )
  if (m.kind === 'report') {
    const existing = s.net.reports.get(me + '/' + m.id)
    const report = (reason: (typeof reasons)[number] | null) =>
      run(async () => {
        await s.send({ type: 'report', to: m.id, reason })
        back()
        notify(reason ? 'Report shared' : 'Report withdrawn')
      })
    return (
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          report(new FormData(e.currentTarget).get('reason') as (typeof reasons)[number])
        }}
      >
        <h2>Raise a concern</h2>
        <Person id={m.id} />
        <p>
          Report only what you’ve personally observed. This is a public statement under your name,
          visible to this person too. It won’t automatically ban anyone.
        </p>
        {reasons.map((r) => (
          <label key={r} className="consent">
            <input
              type="radio"
              name="reason"
              value={r}
              required
              defaultChecked={existing?.reason === r}
            />
            {r}
          </label>
        ))}
        <button disabled={busy} className="primary">
          Share public report
        </button>
        {existing && (
          <button type="button" className="secondary" onClick={() => report(null)}>
            Withdraw report
          </button>
        )}
      </form>
    )
  }
  if (m.kind === 'cut') {
    const cut = (block: boolean) =>
      run(async () => {
        await s.send({ type: 'cut', to: m.id, block })
        close()
        notify(block ? 'Blocked' : 'Link removed')
      })
    const direct = paths.get(m.id)?.length === 2
    return (
      <div className="stack">
        <h2>{direct ? 'Unlink or block' : 'Block this person?'}</h2>
        <Person id={m.id} />
        {direct && (
          <>
            <p>
              Unlink if a friend lost their device or you no longer stand behind the link. Other
              paths can still connect you, including for messages.
            </p>
            <button className="secondary" onClick={() => cut(false)}>
              <Unlink />
              Remove direct link
            </button>
          </>
        )}
        <p>
          Blocking removes the link and stops messages both ways. They can still read public posts.
          The change is public.
        </p>
        <button className="secondary danger" onClick={() => cut(true)}>
          <ShieldBan />
          Block
        </button>
      </div>
    )
  }
  if (m.kind === 'confirmRemove')
    return (
      <div className="stack">
        <h2>Remove this from view?</h2>
        <p>It will disappear from 302.social. Copies remain in the public record.</p>
        <button
          className="secondary danger"
          onClick={() =>
            run(async () => {
              await s.send({ type: 'remove', parent: m.id })
              back()
              notify('Removed from view')
            })
          }
        >
          Remove
        </button>
      </div>
    )
  if (m.kind === 'about')
    return (
      <div className="stack">
        <Logo />
        <h2>HTTP 302 Found</h2>
        <p>We’re redirecting the internet back to the people who made it worth visiting.</p>
        <h3>How it works</h3>
        <p>
          Start with a friend. Meet up, compare codes and both confirm. Now their people are in
          reach too. Anyone along an unbroken path can message you.
        </p>
        <p>
          <b>Trust is yours to decide.</b> People can be fooled, lie, lose a phone or run multiple
          accounts. Check the path on a profile. Reconfirm links with friends and unlink lost
          devices.
        </p>
        <p>
          Public records can be copied, including old posts, links, reports and who messaged whom.
          Only message contents are encrypted.
        </p>
        <p>
          302.social uses{' '}
          <span role="img" aria-label="LLAP" title="LLAP">
            🖖
          </span>
          , an open protocol other apps can use too.
        </p>
        <a className="text" target="_blank" href="/protocol/protocol.md">
          Read the{' '}
          <span role="img" aria-label="LLAP" title="LLAP">
            🖖
          </span>{' '}
          protocol <ArrowUpRight />
        </a>
      </div>
    )
  if (m.kind === 'backup' && s.vault)
    return (
      <div className="stack">
        <h2>Keep your profile safe</h2>
        <p>
          Download an encrypted backup. Keep it somewhere safe, separate from your passphrase. You
          need both to restore this profile on another device.
        </p>
        <p>
          If a device is stolen, restoring won’t disable it. Create a new profile and ask friends to
          unlink the old one.
        </p>
        <button
          className="primary"
          onClick={() => {
            backup(s.vault!)
            back()
          }}
        >
          <Download />
          Download backup
        </button>
        <button onClick={back}>Later in Settings</button>
      </div>
    )
  return (
    <div className="stack">
      <h2>Settings</h2>
      <Person id={me} />
      <button className="secondary" onClick={() => go('Profile')}>
        View my profile
      </button>
      <button className="secondary" onClick={() => show({ kind: 'polls' })}>
        <ChartNoAxesColumn />
        Network polls
      </button>
      {s.vault ? (
        <>
          <button className="secondary" onClick={() => show({ kind: 'verify' })}>
            <ShieldCheck />
            Verify for another app
          </button>
          <button
            className="secondary"
            onClick={() =>
              run(async () => {
                await navigator.clipboard.writeText(me)
                notify('Public profile key copied')
              })
            }
          >
            <Copy />
            Copy public profile key
          </button>
          <button className="secondary" onClick={() => show({ kind: 'backup' })}>
            <Download />
            Back up profile
          </button>
          <p>
            Use a passkey for faster unlock on this device. Your device checks your face,
            fingerprint or PIN. We never collect biometrics.
          </p>
          <button
            className="secondary"
            disabled={busy || !!s.vault.passkey}
            onClick={() =>
              run(async () => {
                s.vault = await enablePasskey(s.me, user.name, s.vault!)
                notify('Passkey enabled')
              })
            }
          >
            <Fingerprint />
            {s.vault.passkey ? 'Passkey enabled' : 'Enable passkey'}
          </button>
          <button className="secondary" onClick={() => location.reload()}>
            <LogOut />
            Lock this device
          </button>
        </>
      ) : (
        <>
          <p>
            You’re exploring a fictional sample. Reload to reset changes. Your own network starts
            empty.
          </p>
          <button className="primary" onClick={() => show({ kind: 'start' })}>
            Start my network
          </button>
        </>
      )}
      <button className="text" onClick={() => show({ kind: 'about' })}>
        About 302.social and{' '}
        <span role="img" aria-label="LLAP" title="LLAP">
          🖖
        </span>
      </button>
    </div>
  )
}
