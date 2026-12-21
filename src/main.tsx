import { createRoot } from 'react-dom/client'
import { useState, useEffect } from 'react'
import '@fontsource-variable/dm-sans/index.css'
import '@fontsource-variable/space-grotesk/index.css'
import './ui/style.css'
import { App } from './ui/App.tsx'
import { Account } from './ui/Account.tsx'
import { Logo } from './ui/common.tsx'
import { Session } from './session.ts'
import { stored, type Vault } from './vault.ts'
function Main() {
  const [session, open] = useState<Session>()
  const [vault, setVault] = useState<Vault>()
  const [error, fail] = useState('')
  useEffect(() => {
    async function start() {
      if (!crypto.subtle)
        throw Error(
          'Open 302.social over HTTPS or localhost to use your device’s security features.',
        )
      const v = await stored()
      if (v) setVault(v)
      else open(await Session.sample())
    }
    start().catch((e) => fail(e.message))
  }, [])
  useEffect(() => session?.watch(), [session])
  return session ? (
    <App key={session.me.id} s={session} open={open} />
  ) : (
    <div className="gate">
      <Logo />
      {vault ? (
        <Account vault={vault} open={open} />
      ) : error ? (
        <>
          <p role="alert">{error}</p>
          <button className="primary" onClick={() => location.reload()}>
            Try again
          </button>
        </>
      ) : (
        <p>Opening your network…</p>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Main />)
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')
