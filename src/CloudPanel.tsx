import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Workflow,
  Boxes,
  Check,
  CircleCheck,
  Cloud,
  CloudOff,
  Copy,
  KeyRound,
  LockKeyhole,
  Package,
  Plus,
  RefreshCw,
  Send,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react'
import { cloudEnabled, CloudError, request } from './cloud/client.ts'
import { remaining, type State } from './cloud/remaining.ts'
import { allocate } from './engine/allocate.ts'
import type { Trip } from './engine/model.ts'
import type { Scenario } from './scenarios.ts'
import { Dialog, initials, sum, Title, tone } from './ui.tsx'
import './cloud-panel.css'
import { Replan } from './Replan.tsx'
import { describeIncident, type Incident } from './engine/incident.ts'

import {
  activeBoard,
  boardLabel,
  savedBoards,
  saveSelection,
  updateMessage,
  validKey,
} from './cloud/boards.ts'
function BoardName({ token }: { token: string }) {
  const [label, setLabel] = useState('')
  useEffect(() => {
    let active = true
    boardLabel(token)
      .then((value) => {
        if (active) setLabel(value)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [token])
  return label ? <span>Board {label}</span> : null
}
type Board = { token: string; state: State }
type Change = 'claim' | 'cancel' | 'deliver'
type Command =
  | { action: 'init'; token: string; batch: Scenario }
  | { action: Change; token: string; revision: number; requestId: string; trip: Trip }
type Disruption = {
  action: 'disrupt'
  token: string
  revision: number
  requestId: string
  incident: Incident
}
type Panel = 'boards' | 'share' | 'replan' | Command | null
const changeLabels = { claim: 'Reserve', cancel: 'Release', deliver: 'Mark delivered' }

function createKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

function errorMessage(error: unknown) {
  if (error instanceof CloudError) {
    switch (error.statusCode) {
      case 401:
      case 403:
        return 'Your session cannot access this board. Sign in again and refresh.'
      case 400:
        return 'The cloud could not accept these inputs. Check the plan and try again.'
      case 404:
        return 'Board unavailable. Check its private key or choose another board.'
      case 429:
        return 'Too many updates. Please wait a moment and try again.'
    }
  }
  return 'Could not confirm the cloud response. Check your connection and try again.'
}

export default function CloudPanel({ batch, owner }: { batch: Scenario; owner?: string }) {
  if (!cloudEnabled) {
    return (
      <>
        <h1>Shared inventory</h1>
        <section className="card cl-start">
          <span className="cl-symbol">
            <CloudOff />
          </span>
          <div>
            <h2>Cloud sync is off in this copy</h2>
            <p>
              Use the hosted WarmLink app to share a board and reserve deliveries. Dispatch, Compare
              and History work locally.
            </p>
          </div>
        </section>
      </>
    )
  }
  return (
    <Workspace key={owner} batch={batch} storageKey={'warmlink.boards.v1.' + (owner ?? 'local')} />
  )
}

function Workspace({ batch, storageKey }: { batch: Scenario; storageKey: string }) {
  const [recent, setRecent] = useState(() => savedBoards(storageKey))
  const [board, setBoard] = useState<Board | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const [joinKey, setJoinKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [transient, setTransient] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [lastSync, setLastSync] = useState('')
  const [copied, setCopied] = useState(false)
  const [reveal, setReveal] = useState(false)
  // Foreground actions invalidate an older in-flight background read.
  const generation = useRef(0)
  const writing = useRef(false)
  const pendingIncident = useRef<{ body: string; requestId: string } | null>(null)
  function incidentId(incident: Incident) {
    const body = JSON.stringify([board?.token, board?.state.revision, incident])
    if (pendingIncident.current?.body !== body)
      pendingIncident.current = { body, requestId: crypto.randomUUID() }
    return pendingIncident.current.requestId
  }
  const state = board?.state

  function open(next: Panel) {
    if (writing.current) return
    generation.current++
    setPanel(next)
    setJoinKey('')
    setCopied(false)
    setReveal(false)
    setError('')
    setMessage('')
  }

  function accept(token: string, next: State, remember = false) {
    if (remember) {
      const entry = { token, title: next.batch.name, opened: Date.now() }
      const { list, persisted } = saveSelection(storageKey, entry, token, recent)
      setRecent(list)
      setTransient(!persisted)
    }
    setBoard({ token, state: next })
    setLastSync(
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    )
    setError('')
  }

  function missing(token: string) {
    const current = board?.token === token
    if (current || recent.some((r) => r.token === token)) {
      const { list } = saveSelection(storageKey, undefined, token, recent)
      setRecent(list)
    }
    if (current) {
      setBoard(null)
      setPanel(null)
      setMessage('')
      setTransient(false)
      setLastSync('')
    }
    setError(
      current
        ? 'This board expired or is unavailable. Choose another board or start a new one.'
        : 'No board found with this key. Check the key or choose another board.',
    )
  }

  async function load(token: string, mode: 'switch' | 'refresh' | 'poll') {
    if (writing.current) return
    const id = ++generation.current
    if (mode !== 'poll') {
      setBusy(true)
      setMessage('')
      setError('')
    }
    try {
      const next = await request(token, 'get')
      if (generation.current !== id) return
      if (!next) {
        missing(token)
        return
      }
      accept(token, next, mode === 'switch')
      if (mode === 'switch') {
        setPanel(null)
        setJoinKey('')
      } else if (state && next.revision !== state.revision) {
        setMessage('A teammate updated this board. The trips and stock below are current.')
      }
    } catch (err) {
      if (generation.current === id) setError(errorMessage(err))
    } finally {
      if (generation.current === id) setBusy(false)
    }
  }

  useEffect(() => {
    const token = activeBoard(storageKey, recent)
    if (token) void load(token, 'switch')
    return () => {
      generation.current++
    }
    // Restore this account's latest board once. Users switch boards explicitly.
  }, [])

  useEffect(() => {
    if (!board || panel || busy || !state) return
    const poll = () => {
      if (document.visibilityState === 'visible') void load(board.token, 'poll')
    }
    const timer = window.setInterval(poll, 15_000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [board, panel, busy])

  async function apply(cmd: Command | Disruption) {
    if (writing.current) return
    writing.current = true
    const id = ++generation.current
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const next =
        cmd.action === 'init'
          ? await request(cmd.token, 'init', { revision: 0, batch: cmd.batch })
          : cmd.action === 'disrupt'
            ? await request(cmd.token, 'disrupt', {
                revision: cmd.revision,
                requestId: cmd.requestId,
                incident: cmd.incident,
              })
            : await request(cmd.token, cmd.action, {
                revision: cmd.revision,
                driver: cmd.trip.driver,
                requestId: cmd.requestId,
              })
      if (id !== generation.current) return
      if (!next) throw Error('Missing board')
      accept(cmd.token, next, cmd.action === 'init')
      setPanel(null)
      const description = {
        disrupt:
          cmd.action === 'disrupt'
            ? describeIncident(next.batch, cmd.incident) + '. The board has been replanned.'
            : '',
        init: 'Board created. Stock is available for reservations.',
        claim: 'Trip reserved. The assigned blankets are held for this volunteer.',
        cancel: 'Reservation released. The available trips have been recalculated.',
        deliver: 'Delivery recorded. The completed trip is locked.',
      }[cmd.action]
      setMessage(
        cmd.action === 'init'
          ? description
          : updateMessage(cmd.revision, next.revision, description),
      )
    } catch (err) {
      if (id !== generation.current) return
      if (err instanceof CloudError && err.statusCode === 404 && cmd.action !== 'init') {
        missing(cmd.token)
      } else if (err instanceof CloudError && err.statusCode === 409) {
        setPanel(null)
        // Never silently replay a different trip after another coordinator wins a race.
        try {
          const latest = await request(cmd.token, 'get')
          if (generation.current !== id) return
          if (!latest) {
            missing(cmd.token)
            return
          }
          accept(cmd.token, latest, cmd.action === 'init')
          setMessage(
            'The board changed before this update finished. Review the refreshed trips before continuing.',
          )
        } catch {
          if (generation.current === id)
            setError('This board changed. Refresh it before trying another update.')
        }
      } else setError(errorMessage(err))
    } finally {
      if (generation.current === id) {
        writing.current = false
        setBusy(false)
      }
    }
  }

  function start() {
    open({ action: 'init', token: createKey(), batch })
  }

  function change(action: Change, trip: Trip) {
    if (!board) return
    open({
      action,
      token: board.token,
      revision: board.state.revision,
      requestId: crypto.randomUUID(),
      trip,
    })
  }

  function close() {
    if (busy) return
    open(null)
  }

  async function copyKey() {
    if (!board) return
    const id = generation.current
    try {
      await navigator.clipboard.writeText(board.token)
      if (generation.current === id) setCopied(true)
    } catch {
      if (generation.current === id) setReveal(true)
    }
  }

  const title =
    panel === 'boards'
      ? 'Open a board'
      : panel === 'share'
        ? 'Share this board'
        : panel === 'replan'
          ? 'Replan'
          : panel?.action === 'init'
            ? 'Create a shared board'
            : panel
              ? changeLabels[panel.action] + ' trip'
              : ''
  const feedback = error ? (
    <div className="cl-alert" role="alert">
      {error}
    </div>
  ) : null
  return (
    <>
      <div className="pageTop cl-heading">
        <div className="heading">
          <h1>Shared inventory</h1>
          {state && (
            <span className="status">
              <Cloud />
              Revision {state.revision}
            </span>
          )}
        </div>
        <div className="actions">
          {board && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => void load(board.token, 'refresh')}
            >
              <RefreshCw /> Refresh
            </button>
          )}
          <button className="btn" disabled={busy} onClick={() => open('boards')}>
            <KeyRound /> {board || recent.length ? 'Boards' : 'Join board'}
          </button>
          {board && (
            <button className="btn primary" disabled={busy} onClick={() => open('share')}>
              <Users /> Share
            </button>
          )}
        </div>
      </div>
      {!panel && feedback}
      {message && (
        <div role="status" className="notice">
          {message}
          <button onClick={() => setMessage('')}>Dismiss</button>
        </div>
      )}
      {transient && (
        <p className="cl-alert">
          Storage is unavailable. Copy your private key from Share before leaving this tab.
        </p>
      )}
      {board ? (
        <BoardView
          state={board.state}
          token={board.token}
          busy={busy}
          lastSync={lastSync}
          change={change}
          start={start}
          replan={() => open('replan')}
        />
      ) : busy && !panel ? (
        <div className="card empty" role="status">
          Opening your board…
        </div>
      ) : (
        <section className="card cl-start">
          <span className="cl-symbol">
            <Warehouse />
          </span>
          <div>
            <h2>Start from your dispatch plan</h2>
            <p>
              Share a copy of <strong>{batch.name}</strong> with your team. Each reservation holds
              the blankets and volunteer for one trip.
            </p>
            <div className="cl-summary">
              <span>
                <Package />
                {batch.stock} blankets
              </span>
              <span>
                <Warehouse />
                {batch.shelters.length} shelters
              </span>
              <span>
                <Users />
                {batch.drivers.filter((d) => d.available).length} available volunteers
              </span>
            </div>
          </div>
          <button className="btn primary" disabled={busy} onClick={start}>
            <Plus />
            Create board
          </button>
        </section>
      )}
      {panel === 'replan'
        ? board && (
            <Replan
              batch={board.state.batch}
              state={board.state}
              close={close}
              busy={busy}
              error={error}
              confirm={(incident) =>
                void apply({
                  action: 'disrupt',
                  incident,
                  token: board.token,
                  requestId: incidentId(incident),
                  revision: board.state.revision,
                })
              }
            />
          )
        : panel && (
            <Dialog label={title} close={close} className="cl-dialog">
              <Title title={title} close={close} />
              <div className="details">
                {panel === 'boards' ? (
                  <>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        const key = joinKey.trim().toLowerCase()
                        if (!validKey.test(key))
                          setError('Paste the complete 64-character WarmLink board key.')
                        else void load(key, 'switch')
                      }}
                    >
                      <label>
                        Private board key
                        <input
                          autoComplete="off"
                          type="password"
                          value={joinKey}
                          disabled={busy}
                          onChange={(e) => {
                            setJoinKey(e.target.value)
                            setError('')
                          }}
                          placeholder="Paste a WarmLink board key"
                          required
                        />
                      </label>
                      <button
                        type="submit"
                        className="btn primary"
                        disabled={busy || !joinKey.trim()}
                      >
                        Join board <ArrowRight />
                      </button>
                    </form>
                    {recent.length > 0 && (
                      <>
                        <h4>Recent boards on this device</h4>
                        {recent.map((r, i) => (
                          <button
                            key={i}
                            disabled={busy || board?.token === r.token}
                            className="cl-recent"
                            onClick={() => void load(r.token, 'switch')}
                          >
                            <span>
                              {r.title} · <BoardName token={r.token} />
                              <small>Opened {new Date(r.opened).toLocaleString()}</small>
                            </span>
                            {board?.token === r.token ? 'Current' : <ArrowRight />}
                          </button>
                        ))}
                      </>
                    )}
                  </>
                ) : panel === 'share' && board ? (
                  <>
                    <p>
                      Anyone who signs in with this private key can view your board and update
                      deliveries. Share it only with trusted teammates.
                    </p>
                    <p>
                      On their device, open Shared inventory, choose Join board or Boards, and paste
                      the key.
                    </p>
                    {reveal && (
                      <label>
                        Private board key
                        <input readOnly value={board.token} onFocus={(e) => e.target.select()} />
                      </label>
                    )}
                    <div className="cl-confirm">
                      <button className="btn" onClick={() => setReveal(!reveal)}>
                        {reveal ? 'Hide key' : 'Show key'}
                      </button>
                      <button className="btn primary" onClick={copyKey}>
                        {copied ? (
                          <>
                            <Check /> Key copied
                          </>
                        ) : (
                          <>
                            <Copy />
                            Copy key
                          </>
                        )}
                      </button>
                    </div>
                  </>
                ) : typeof panel === 'object' ? (
                  <>
                    {panel.action === 'init' ? (
                      <>
                        <h4>{batch.name}</h4>
                        <p>
                          This uploads the current plan inputs to AWS, including shelter and
                          volunteer names. Use fictional details for this demo.
                        </p>
                        <p>
                          The new board starts with {batch.stock} blankets. Future planner edits
                          stay local. Any existing boards remain available under Boards.
                        </p>
                        <p>
                          This browser remembers board keys on this device. Use a private window on
                          shared computers. Boards expire after 14 days without changes.
                        </p>
                      </>
                    ) : (
                      state && <Decision state={state} action={panel.action} trip={panel.trip} />
                    )}
                    <div className="cl-confirm">
                      <button disabled={busy} className="btn" onClick={close}>
                        Back
                      </button>
                      <button
                        disabled={busy}
                        className="btn primary"
                        onClick={() => void apply(panel)}
                      >
                        {busy
                          ? 'Saving…'
                          : panel.action === 'init'
                            ? 'Create board'
                            : changeLabels[panel.action]}
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
              {feedback}
            </Dialog>
          )}
    </>
  )
}

function Decision({ state, action, trip }: { state: State; action: Change; trip: Trip }) {
  const driver = state.batch.drivers.find((d) => d.id === trip.driver)!
  const site = state.batch.shelters.find((s) => s.id === trip.shelter)!
  return (
    <>
      <h4>
        {driver.name} → {site.name}
      </h4>
      <p>
        {trip.quantity} blankets · {driver.minutes[site.id] + state.batch.delay} min planned travel
      </p>
      <p>
        {action === 'claim'
          ? 'This holds the volunteer and stock for this trip across the shared board.'
          : action === 'cancel'
            ? 'The volunteer and blankets will be available for new trips. WarmLink will recalculate the plan.'
            : 'Confirm that the shelter received the entire load. This completes the trip and cannot be undone.'}
      </p>
    </>
  )
}

function BoardView({
  token,
  state,
  busy,
  lastSync,
  change,
  start,
  replan,
}: {
  token: string
  state: State
  busy: boolean
  lastSync: string
  change: (a: Change, t: Trip) => void
  start: () => void
  replan: () => void
}) {
  const { batch, claims } = state
  const free = useMemo(() => remaining(state), [state])
  const plan = useMemo(() => allocate(free), [free])
  const delivered = sum(claims.filter((c) => c.status === 'delivered').map((c) => c.quantity))
  const reserved = batch.stock - free.stock - delivered
  const needed = sum(free.shelters.map((s) => s.need))
  const stats = [
    [Boxes, 'Starting stock', batch.stock, 'orange'],
    [Package, 'Available', free.stock, 'blue'],
    [Truck, 'Reserved', reserved, 'purple'],
    [CircleCheck, 'Delivered', delivered, 'teal'],
  ] as const
  const trips = [...claims, ...plan.trips.map((t) => ({ ...t, status: 'suggested' as const }))]
  return (
    <>
      <div className="card metrics" aria-label="Blanket inventory">
        {stats.map(([Icon, title, count, toneName]) => (
          <div className="metric" key={title}>
            <span className={'metricIcon ' + toneName}>
              <Icon />
            </span>
            <div>
              <div className="metricLabel">{title}</div>
              <div className="value">{count}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="cl-columns">
        <section className="card">
          <div className="panelTop">
            <h2>Volunteer trips</h2>
            <span className="count">{trips.length}</span>
            <button
              className="link"
              onClick={replan}
              disabled={
                busy ||
                !free.stock ||
                !free.shelters.length ||
                !free.drivers.some((d) => d.available)
              }
            >
              <Workflow />
              Replan
            </button>
          </div>
          <div className="cl-meta">
            <span>
              <Warehouse />
              <BoardName key={token} token={token} /> · {batch.name} · {batch.hub} · {batch.delay}{' '}
              min fog
            </span>
            <small>{busy ? 'Syncing…' : 'Checked ' + lastSync}</small>
          </div>
          {trips.map((t) => {
            const i = batch.drivers.findIndex((d) => d.id === t.driver)
            const driver = batch.drivers[i]
            const s = batch.shelters.find((x) => x.id === t.shelter)!
            return (
              <div className="cl-trip" key={t.driver}>
                <span className={'avatar a' + (i % 5)}>{initials(driver.name)}</span>
                <div className="cl-person">
                  <strong>{driver.name}</strong>
                  <span>
                    <ArrowRight />
                    {s.name}
                  </span>
                </div>
                <div className="cl-load">
                  <strong>{t.quantity} blankets</strong>
                  <span>
                    {t.status === 'reserved' ? driver.minutes[s.id] + batch.delay : t.eta} min trip
                  </span>
                </div>
                <span className={'cl-chip ' + t.status}>{t.status}</span>
                <div className="cl-controls">
                  {t.status === 'suggested' ? (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => change('claim', t)}
                      aria-label={'Reserve trip for ' + driver.name}
                    >
                      <LockKeyhole /> Reserve
                    </button>
                  ) : t.status === 'reserved' ? (
                    <>
                      <button
                        disabled={busy}
                        className="link"
                        onClick={() => change('cancel', t)}
                        aria-label={'Release trip for ' + driver.name}
                      >
                        Release
                      </button>
                      <button
                        disabled={busy}
                        className="btn"
                        onClick={() => change('deliver', t)}
                        aria-label={'Mark delivered for ' + driver.name}
                      >
                        <Send /> Mark delivered
                      </button>
                    </>
                  ) : (
                    <span className="good check">
                      <Check /> Complete
                    </span>
                  )}
                </div>
              </div>
            )
          })}
          {!trips.length && (
            <p className="empty">
              No feasible trips for these inputs. Edit the plan in Dispatch and create a new board
              to use the revised inputs. Existing boards keep their own stock.
            </p>
          )}
          <p className="cl-help">
            Suggested trips use the remaining stock and eligible drivers. Only a reservation holds
            stock. Travel times are simulated.
          </p>
        </section>
        <section className="card">
          <div className="panelTop">
            <h2>Shelter requests</h2>
            <span className="count">{needed} open</span>
          </div>
          <div className="cl-legend">
            <span>
              <i />
              Delivered
            </span>
            <span>
              <i />
              Reserved
            </span>
            <span>
              <i />
              Open
            </span>
          </div>
          {batch.shelters.map((s) => {
            const assigned = claims.filter((c) => c.shelter === s.id)
            const done = sum(
              assigned.filter((c) => c.status === 'delivered').map((c) => c.quantity),
            )
            const held = sum(assigned.filter((c) => c.status === 'reserved').map((c) => c.quantity))
            return (
              <div className="cl-site" key={s.id}>
                <div className="spread">
                  <strong>{s.name}</strong>
                  <span className={'tier ' + tone(s.priority)}>{s.priority}</span>
                </div>
                <div className="cl-track" aria-hidden>
                  <span style={{ width: (done / s.need) * 100 + '%' }} />
                  <span style={{ width: (held / s.need) * 100 + '%' }} />
                </div>
                <small>
                  {done} delivered · {held} reserved · {s.need - done - held} open
                </small>
              </div>
            )
          })}
        </section>
      </div>
      <div className="cl-footer">
        <p>
          Checks for updates every 15 seconds while this board is open. Start a separate board to
          use your current dispatch plan.
        </p>
        <button className="btn" disabled={busy} onClick={start}>
          <Plus /> New board
        </button>
      </div>
    </>
  )
}
