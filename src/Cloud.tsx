import { useEffect, useState } from 'react'
import { Cloud, ShieldCheck, LogOut, ArrowRight } from 'lucide-react'
import CloudPanel from './CloudPanel.tsx'
import type { Scenario } from './scenarios.ts'
import {
  cloudEnabled,
  identity,
  signIn,
  signOut,
  completeSignIn,
  returning,
  sessionEnded,
} from './cloud/client.ts'

export function CloudTab({ batch }: { batch: Scenario }) {
  const [session, setSession] = useState(identity)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(returning)
  useEffect(() => {
    if (!cloudEnabled) return
    completeSignIn()
      .then(() => setSession(identity()))
      .catch(() => setError('Sign-in could not finish. Please try again in this tab.'))
      .finally(() => setBusy(false))
  }, [])
  useEffect(() => {
    if (!session) return
    const expired = () => {
      setSession(undefined)
      setError('Your session expired. Sign in again to resume.')
    }
    const timer = setTimeout(expired, Math.max(0, session.expires - Date.now()))
    window.addEventListener(sessionEnded, expired)
    return () => {
      clearTimeout(timer)
      window.removeEventListener(sessionEnded, expired)
    }
  }, [session])
  if (!cloudEnabled) return <CloudPanel batch={batch} />
  if (!session)
    return (
      <>
        <div className="heading">
          <h1>Shared inventory</h1>
          <span className="status">
            <Cloud /> AWS
          </span>
        </div>
        <section className="card cl-start">
          <span className="cl-symbol">
            <ShieldCheck />
          </span>
          <div>
            <h2>Coordinate deliveries with your team</h2>
            <p>
              Sign in or create an account to reserve blankets, release a trip or record a delivery.
              Bring a plan from Dispatch or join a teammate’s board with its private key.
            </p>
            <p>
              Your planner stays on this device until you choose to create a board. Use fictional
              dispatch data for this demo.
            </p>
            {error && (
              <div role="alert" className="cl-alert">
                {error}
              </div>
            )}
          </div>
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              signIn(batch).catch(() => {
                setBusy(false)
                setError('Enable storage in this browser to sign in.')
              })
            }}
          >
            {busy ? 'Connecting…' : 'Sign in with Cognito'} <ArrowRight />
          </button>
        </section>
      </>
    )
  return (
    <>
      <CloudPanel owner={session.sub} batch={batch} />
      <div className="spread">
        <span className="muted">Signed in · WarmLink demo</span>
        <button className="btn" onClick={signOut}>
          <LogOut />
          Sign out
        </button>
      </div>
    </>
  )
}
