import { access } from './engine/access.ts'
import { ArrowRight, ChartNoAxesCombined, Clock3, Lightbulb, SlidersHorizontal } from 'lucide-react'
import type { Scenario } from './scenarios.ts'
import type { Plan } from './engine/model.ts'
import { Dialog, priorities, Title, tone, sum } from './ui.tsx'
export type Result = { b: Scenario; p: Plan; baseline: Plan }

export function Why({
  b,
  p,
  baseline,
  index: j,
  close,
  edit,
}: Result & { index: number; close: () => void; edit: () => void }) {
  const s = b.shelters[j]
  const trips = p.trips.filter((t) => t.shelter === s.id)
  const { eligible, capacity, earliest } = access(b, s)
  const qty = p.coverage[s.id]
  const unmet = s.need - qty
  const available = b.drivers.filter((d) => d.available)

  const higher = sum(p.byPriority.slice(0, priorities.indexOf(s.priority)))
  const unmetReason = !unmet
    ? 'This request is fully covered within its receiving window.'
    : !available.length
      ? 'There are no available volunteers in this batch.'
      : !eligible.length
        ? 'Even the fastest available arrival takes ' +
          earliest +
          ' min, missing closing by ' +
          (earliest - s.closes) +
          ' min.'
        : !b.stock
          ? 'There are no blankets in stock.'
          : capacity < s.need && qty === capacity
            ? 'All on-time volunteers together can carry only ' + capacity + ' blankets here.'
            : !p.remaining
              ? 'All ' +
                b.stock +
                ' blankets are allocated. ' +
                higher +
                ' go to higher priorities. Within this priority, the optimizer balances fill rates subject to capacity and deadlines.'
              : 'Eligible drivers are limited to one destination. This plan balances priority, coverage and travel across all requests.'
  return (
    <Dialog close={close} label="Shelter details">
      <Title title={s.name} close={close} />
      <div className="details">
        <div className="spread">
          <span className={'tier ' + tone(s.priority)}>{s.priority}</span>
          <span className="muted">
            <Clock3 /> Closes in {s.closes} min
          </span>
        </div>
        <h3>
          {qty} of {s.need} blankets planned
        </h3>
        <p>{unmetReason}</p>
        {eligible.length === 1 && (
          <p className="note">
            <Lightbulb />
            {eligible[0].name} is the only available volunteer who can arrive on time. If they
            cancel, no other driver can meet this deadline.
          </p>
        )}
        <h4>Volunteer options</h4>
        <table className="options">
          <thead>
            <tr>
              <th>Volunteer</th>
              <th>ETA</th>
              <th>Decision</th>
            </tr>
          </thead>
          <tbody>
            {b.drivers.map((d) => {
              const t = trips.find((t) => t.driver === d.id)
              const other = p.trips.find((t) => t.driver === d.id)
              const eta = d.minutes[s.id] + b.delay
              return (
                <tr key={d.id}>
                  <td>{d.name}</td>
                  <td>{d.available ? eta + ' min' : '—'}</td>
                  <td className={t ? 'good' : ''}>
                    {!d.available
                      ? 'Unavailable'
                      : eta > s.closes
                        ? 'Too late'
                        : t
                          ? t.quantity + ' of ' + d.capacity + ' planned'
                          : other
                            ? 'To ' + b.shelters.find((x) => x.id === other.shelter)?.name
                            : 'Standby'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="note">
          <ChartNoAxesCombined /> Nearest-first plans {baseline.coverage[s.id]} blankets here.
          WarmLink plans {qty}.
        </p>
      </div>
      <div className="dialogFoot">
        <button className="btn primary" onClick={edit}>
          <SlidersHorizontal /> Edit inputs
        </button>
      </div>
    </Dialog>
  )
}

export function Comparison({ b, p, baseline: n, back }: Result & { back: () => void }) {
  const delta = p.delivered - n.delivered
  const tier = p.byPriority.findIndex((q, i) => q !== n.byPriority[i])
  const change = tier === -1 ? 0 : p.byPriority[tier] - n.byPriority[tier]
  const rows = [
    ['Blankets allocated', n.delivered, p.delivered],
    ...priorities.map((a, i) => [a + ' blankets', n.byPriority[i], p.byPriority[i]]),
    [
      'Shelters reached',
      Object.values(n.coverage).filter(Boolean).length,
      Object.values(p.coverage).filter(Boolean).length,
    ],
    ['Driver minutes', n.minutes, p.minutes],
    ['Blankets left in stock', n.remaining, p.remaining],
  ]
  const fmt = (v: number) => (v > 0 ? '+' + v : String(v))
  const outcome = change
    ? 'WarmLink assigns ' +
      change +
      ' more blanket' +
      (change === 1 ? '' : 's') +
      ' to ' +
      priorities[tier].toLowerCase() +
      '-priority shelters' +
      (delta < 0
        ? ' but ' + -delta + ' fewer blanket' + (delta === -1 ? '' : 's') + ' overall.'
        : '.')
    : 'Both plans allocate the same quantities at each priority.'
  return (
    <div className="comparison">
      <div className="note">
        <Lightbulb />
        <div>
          <strong>{outcome}</strong>
          <p>
            Nearest-first picks the fastest feasible trip repeatedly. WarmLink considers all
            volunteers together and protects higher priorities first.
          </p>
        </div>
      </div>
      <div className="card">
        <div className="panelTop">
          <h2>Results for the same inputs</h2>
        </div>
        <div className="scroll">
          <table className="compareTable">
            <thead>
              <tr>
                <th>Metric</th>
                <th>Nearest first</th>
                <th>WarmLink</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([name, a, v]) => (
                <tr key={name}>
                  <td>{name}</td>
                  <td>{a}</td>
                  <td>
                    <strong>{v}</strong>
                  </td>
                  <td>{fmt(+v - +a)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <div className="panelTop">
          <h2>Blankets by shelter</h2>
        </div>
        <div className="scroll">
          <table className="compareTable">
            <thead>
              <tr>
                <th>Shelter</th>
                <th>Requested</th>
                <th>Nearest first</th>
                <th>WarmLink</th>
              </tr>
            </thead>
            <tbody>
              {b.shelters.map((s) => (
                <tr key={s.id}>
                  <td>
                    {s.name} <span className={'tier ' + tone(s.priority)}>{s.priority}</span>
                  </td>
                  <td>{s.need}</td>
                  <td>{n.coverage[s.id]}</td>
                  <td>
                    <strong>{p.coverage[s.id]}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <button className="btn" onClick={back}>
        View dispatch plan <ArrowRight />
      </button>
    </div>
  )
}

export function Guide({ close }: { close: () => void }) {
  return (
    <Dialog label="How WarmLink works" close={close}>
      <Title title="How WarmLink works" close={close} />
      <div className="details">
        <h4>Plan one winter relief run</h4>
        <p>
          Pick a sample or edit its inputs. One hub supplies every trip. Each available driver can
          serve one shelter. Multiple drivers may serve the same shelter.
        </p>
        <h4>What the optimizer values</h4>
        <ol>
          <li>Discard trips that would arrive after closing, including the fog delay.</li>
          <li>
            Maximize Critical blankets first, then High, then Standard. This can reduce the total
            number delivered.
          </li>
          <li>
            Balance the percentage of each request filled within the same priority, then minimize
            total driver minutes and trip count.
          </li>
        </ol>
        <h4>Try the two-driver puzzle</h4>
        <p>
          Select “Last two deliveries” and open Compare. Then add three minutes of fog. Can either
          volunteer still reach Lake in time?
        </p>
        <h4>Planning and sharing</h4>
        <p>
          The sample routes, people and requests are fictional. Each shelter keeps its illustrative
          map position when other sites are removed. Trip times include the fog delay. Dispatch
          stays local. Only creating a cloud board sends the plan inputs to AWS. No messages go to
          drivers.
        </p>
        <p>
          The last 12 runs are stored in this browser when storage is available. Clearing history
          removes stored runs. Export CSV saves the current plan.
        </p>
      </div>
    </Dialog>
  )
}
