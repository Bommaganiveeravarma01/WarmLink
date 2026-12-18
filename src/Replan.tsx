import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CloudFog,
  Clock3,
  UserRoundMinus,
  WandSparkles,
} from 'lucide-react'
import { allocate } from './engine/allocate.ts'
import { applyIncident, conflict, previewIncident, type Incident } from './engine/incident.ts'
import { limits, type Trip } from './engine/model.ts'
import type { Scenario } from './scenarios.ts'
import { remaining, type State } from './cloud/remaining.ts'
import { Dialog, Title } from './ui.tsx'
import './day3.css'

export type Preview = ReturnType<typeof previewIncident>

export function TripChanges({ result }: { result: Preview }) {
  const label = (trip: Trip | undefined, id: string, now: boolean) => {
    if (!trip)
      return (now ? result.next.drivers.find((d) => d.id === id)?.available : true)
        ? 'Standby'
        : 'Unavailable'
    return result.next.shelters.find((s) => s.id === trip.shelter)!.name + ' · ' + trip.quantity
  }
  return (
    <section className="trip-changes">
      {result.changes.length === 0 ? (
        <p>Every destination and load stays the same.</p>
      ) : (
        <>
          <div className="change-row change-label">
            <span>Volunteer</span>
            <span>Before</span>
            <span />
            <span>Replanned</span>
          </div>
          {result.changes.map(({ driver, old, current }) => (
            <div key={driver.id} className="change-row">
              <strong>{driver.name}</strong>
              <span>{label(old, driver.id, false)}</span>
              <ArrowRight aria-hidden />
              <span>{label(current, driver.id, true)}</span>
            </div>
          ))}
        </>
      )}
    </section>
  )
}

export function RecoveryStats({ result }: { result: Preview }) {
  const { before, after, surviving, delta } = result
  return (
    <div aria-live="polite" className="recovery">
      <div>
        Before<strong>{before.delivered}</strong>
      </div>
      <div>
        Without replanning<strong>{surviving}</strong>
      </div>
      <div>
        Replanned
        <strong>
          {after.delivered}{' '}
          <small>
            {delta > 0 ? '+' : ''}
            {delta}
          </small>
        </strong>
      </div>
    </div>
  )
}

const options = [
  { kind: 'cancelDriver', title: 'Volunteer cancels', icon: UserRoundMinus },
  { kind: 'delay', title: 'Fog delay', icon: CloudFog },
  { kind: 'closeEarly', title: 'Earlier closing', icon: Clock3 },
] as const

type Props = {
  batch: Scenario
  state?: State
  busy?: boolean
  error?: string
  close: () => void
  confirm: (event: Incident, result: Preview) => void
}
export function Replan({ batch, state, busy = false, error, close, confirm }: Props) {
  const free = useMemo(() => (state ? remaining(state) : batch), [batch, state])
  const original = useMemo(() => allocate(free), [free])
  const drivers = free.drivers.filter((d) => d.available)
  const shelters = free.shelters.filter((s) => s.closes > 0)
  const maxFog = limits.delay - free.delay
  const [kind, setKind] = useState<Incident['kind']>(
    drivers.length ? 'cancelDriver' : maxFog ? 'delay' : 'closeEarly',
  )
  const [driver, setDriver] = useState(
    () =>
      drivers.find((d) => d.id === 'd1' && original.trips.some((t) => t.driver === d.id))?.id ??
      original.trips[0]?.driver ??
      drivers[0]?.id,
  )
  const [shelter, setShelter] = useState(() => shelters[0]?.id)
  const [fog, setFog] = useState(String(Math.min(maxFog, 8)))
  const [early, setEarly] = useState(String(Math.min(shelters[0]?.closes ?? 0, 10)))
  const site = shelters.find((s) => s.id === shelter)
  const max = kind === 'delay' ? maxFog : (site?.closes ?? 0)
  const preview = useMemo(() => {
    const event: Incident =
      kind === 'cancelDriver'
        ? { kind, driver }
        : kind === 'delay'
          ? { kind, minutes: Number(fog) }
          : { kind, shelter, minutes: Number(early) }
    if (
      kind !== 'cancelDriver' &&
      (!Number.isInteger(Number(kind === 'delay' ? fog : early)) ||
        Number(kind === 'delay' ? fog : early) < 1 ||
        Number(kind === 'delay' ? fog : early) > max)
    )
      return
    const issue = state ? conflict(applyIncident(batch, event), state.claims) : undefined
    return { event, issue, result: previewIncident(free, event, original) }
  }, [kind, driver, fog, shelter, early, max, free, original, state, batch])
  const result = preview?.result
  const deficits =
    result?.next.shelters.filter(
      (s) => result.before.coverage[s.id] > result.after.coverage[s.id],
    ) ?? []
  return (
    <Dialog label="Replan after a disruption" close={busy ? () => {} : close} className="replan">
      <Title title="Replan after a disruption" close={busy ? () => {} : close} />
      <div className="details">
        <p>
          {state
            ? 'Preview the remaining stock. Held and delivered loads stay locked. Applying this change updates the shared board.'
            : 'Preview one change to this plan. Your current dispatch stays in place until you apply it.'}
        </p>
        <fieldset disabled={busy} className="incident-fields">
          <div className="incident-types">
            {options.map(({ kind: k, title, icon: Icon }) => (
              <button
                key={k}
                aria-pressed={kind === k}
                disabled={
                  k === 'cancelDriver'
                    ? !drivers.length
                    : k === 'closeEarly'
                      ? !shelters.length
                      : !maxFog
                }
                onClick={() => setKind(k)}
              >
                <Icon />
                {title}
              </button>
            ))}
          </div>
          <div className="incident-inputs">
            {kind === 'cancelDriver' ? (
              <label>
                Volunteer
                <select value={driver} onChange={(e) => setDriver(e.target.value)}>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                      {original.trips.some((t) => t.driver === d.id) ? '' : ' · standby'}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                {kind === 'closeEarly' && (
                  <label>
                    Shelter
                    <select
                      value={shelter}
                      onChange={(e) => {
                        const id = e.target.value
                        setShelter(id)
                        setEarly(String(Math.min(shelters.find((s) => s.id === id)!.closes, 10)))
                      }}
                    >
                      {shelters.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} · {s.closes} min
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  {kind === 'delay' ? 'Additional fog per trip' : 'Close earlier by'} (min)
                  <input
                    type="number"
                    min={1}
                    max={max}
                    step={1}
                    value={kind === 'delay' ? fog : early}
                    onChange={(e) =>
                      kind === 'delay' ? setFog(e.target.value) : setEarly(e.target.value)
                    }
                  />
                </label>
              </>
            )}
          </div>
        </fieldset>
        {!result ? (
          <p role="alert">
            {max > 0
              ? 'Enter a whole number from 1 to ' + max + ' minutes.'
              : 'There are no further disruptions to apply. Review the inputs in Dispatch.'}
          </p>
        ) : preview?.issue ? (
          <p className="note" role="alert">
            <AlertTriangle />
            {preview.issue}
          </p>
        ) : (
          <>
            <h4>Blankets on time{state ? ' · uncommitted stock' : ''}</h4>
            <RecoveryStats result={result} />
            <p>
              {!result.before.trips.length
                ? 'The original plan has no feasible trips.'
                : result.lost.length === 0
                  ? 'Every original trip still fits its deadline.'
                  : result.lost
                      .map((t) => {
                        const d = result.next.drivers.find((d) => d.id === t.driver)!
                        const s = result.next.shelters.find((s) => s.id === t.shelter)!
                        return d.available
                          ? d.name +
                              ' would arrive ' +
                              (t.eta - s.closes) +
                              ' min late at ' +
                              s.name +
                              '.'
                          : d.name +
                              ' can no longer take ' +
                              t.quantity +
                              ' blankets to ' +
                              s.name +
                              '.'
                      })
                      .join(' ')}{' '}
              {result.delta > 0
                ? 'Replanning adds ' +
                  result.delta +
                  (result.delta === 1 ? ' blanket' : ' blankets') +
                  ' compared with the surviving trips.'
                : result.delta < 0
                  ? 'Higher priority requests take precedence even if fewer blankets fit.'
                  : 'Replanning keeps the same total as the surviving trips.'}
            </p>
            {deficits.length > 0 && (
              <p className="shortfalls">
                <strong>Reduced coverage</strong> ·{' '}
                {deficits
                  .map(
                    (s) =>
                      s.name +
                      ' ' +
                      result.before.coverage[s.id] +
                      ' → ' +
                      result.after.coverage[s.id],
                  )
                  .join(' · ')}
              </p>
            )}
            <TripChanges result={result} />
          </>
        )}
        {error && (
          <p className="cl-alert" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="dialogFoot">
        <button className="btn" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          className="btn primary"
          disabled={busy || !preview || !!preview.issue}
          onClick={() => preview && confirm(preview.event, preview.result)}
        >
          <WandSparkles />
          {busy ? 'Applying…' : state ? 'Update shared board' : 'Apply new plan'}
        </button>
      </div>
    </Dialog>
  )
}
