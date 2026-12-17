import { useState } from 'react'
import { Play, Plus, Trash2, RotateCcw } from 'lucide-react'
import { limits, validate } from './engine/model.ts'
import type { Priority } from './engine/model.ts'
import type { Scenario } from './scenarios.ts'
import { Choose, Dialog, priorities, Title } from './ui.tsx'

function Num({
  value,
  set,
  label,
  max,
  min = 1,
}: {
  value: number
  set: (n: number) => void
  label: string
  max: number
  min?: number
}) {
  return (
    <input
      type="number"
      aria-label={label}
      required
      min={min}
      max={max}
      value={Number.isFinite(value) ? value : ''}
      onChange={(e) => set(e.target.valueAsNumber)}
    />
  )
}
function fresh(list: { id: string }[], prefix: string) {
  let n = 0
  while (list.some((x) => x.id === prefix + n)) n++
  return prefix + n
}
const tabs = ['Shelters', 'Volunteers', 'Trip times']
export function Editor({
  data,
  original,
  close,
  save,
}: {
  data: Scenario
  original: Scenario
  close: () => void
  save: (draft: Scenario) => void
}) {
  const [b, B] = useState(() => structuredClone(data))
  const [tab, T] = useState(0)
  const [error, E] = useState('')
  function change(f: (draft: Scenario) => void) {
    const next = structuredClone(b)
    f(next)
    B(next)
    E('')
  }
  function run() {
    try {
      validate(b)
      for (const items of [b.drivers, b.shelters]) {
        if (!items.length) throw Error('Include at least one shelter and one volunteer.')
        if (new Set(items.map((x) => x.name.trim().toLowerCase())).size !== items.length)
          throw Error('Give each volunteer and each shelter a distinct name.')
      }
      save({
        ...b,
        shelters: b.shelters.map((s) => ({ ...s, name: s.name.trim() })),
        drivers: b.drivers.map((d) => ({ ...d, name: d.name.trim() })),
      })
    } catch (e) {
      E((e as Error).message)
    }
  }
  return (
    <Dialog className="editor" close={close} label="Edit dispatch inputs">
      <Title title="Edit inputs" close={close} />
      <div className="editorBody">
        <div className="fields">
          <label>
            Available blankets
            <Num
              value={b.stock}
              min={0}
              max={limits.stock}
              label="Available blankets"
              set={(v) => change((x) => (x.stock = v))}
            />
          </label>
          <label>
            Fog delay per trip (min)
            <Num
              value={b.delay}
              min={0}
              max={limits.delay}
              label="Fog delay per trip"
              set={(v) => change((x) => (x.delay = v))}
            />
          </label>
        </div>
        <div className="tabs">
          {tabs.map((t, i) => (
            <button key={i} aria-pressed={tab === i} onClick={() => T(i)}>
              {t}
            </button>
          ))}
        </div>
        {tab === 0 && (
          <>
            <p>
              Closing times are minutes from now. A trip arriving exactly at closing time counts.
            </p>
            <div className="scroll">
              <table className="inputs compact">
                <thead>
                  <tr>
                    <th>Shelter</th>
                    <th>Demand</th>
                    <th>Priority</th>
                    <th>Closes in</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {b.shelters.map((s, j) => (
                    <tr key={s.id}>
                      <td>
                        <input
                          aria-label={'Shelter ' + (j + 1)}
                          value={s.name}
                          maxLength={48}
                          onChange={(e) => change((x) => (x.shelters[j].name = e.target.value))}
                        />
                      </td>
                      <td data-name="Demand">
                        <Num
                          label={s.name + ' demand'}
                          value={s.need}
                          max={limits.need}
                          set={(v) => change((x) => (x.shelters[j].need = v))}
                        />
                      </td>
                      <td data-name="Priority">
                        <Choose
                          label={s.name + ' priority'}
                          value={s.priority}
                          set={(v) => change((x) => (x.shelters[j].priority = v as Priority))}
                          items={[...priorities]}
                        />
                      </td>
                      <td data-name="Closes in">
                        <Num
                          label={s.name + ' closing minutes'}
                          value={s.closes}
                          min={0}
                          max={limits.minutes}
                          set={(v) => change((x) => (x.shelters[j].closes = v))}
                        />
                      </td>
                      <td>
                        <button
                          className="square"
                          aria-label={'Remove ' + s.name}
                          disabled={b.shelters.length === 1}
                          onClick={() =>
                            change((x) => {
                              x.shelters.splice(j, 1)
                              x.drivers.forEach((d) => delete d.minutes[s.id])
                            })
                          }
                        >
                          <Trash2 />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className="add"
              disabled={b.shelters.length >= limits.shelters}
              onClick={() =>
                change((x) => {
                  const id = fresh(x.shelters, 's')
                  x.shelters.push({
                    id,
                    name: 'New shelter ' + (Number(id.slice(1)) + 1),
                    need: 10,
                    closes: 30,
                    priority: 'Standard',
                  })
                  x.drivers.forEach((d) => (d.minutes[id] = 20))
                })
              }
            >
              <Plus /> Add shelter ({b.shelters.length}/{limits.shelters})
            </button>
          </>
        )}
        {tab === 1 && (
          <>
            <p>
              Each available volunteer can make one trip to one shelter. Capacity is measured in
              blankets.
            </p>
            <div className="scroll">
              <table className="inputs compact">
                <thead>
                  <tr>
                    <th>Volunteer</th>
                    <th>Capacity</th>
                    <th>Available</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {b.drivers.map((d, i) => (
                    <tr key={d.id}>
                      <td>
                        <input
                          aria-label={'Volunteer ' + (i + 1)}
                          value={d.name}
                          maxLength={48}
                          onChange={(e) => change((x) => (x.drivers[i].name = e.target.value))}
                        />
                      </td>
                      <td data-name="Capacity">
                        <Num
                          label={d.name + ' capacity'}
                          value={d.capacity}
                          max={limits.capacity}
                          set={(v) => change((x) => (x.drivers[i].capacity = v))}
                        />
                      </td>
                      <td data-name="Available">
                        <input
                          type="checkbox"
                          aria-label={d.name + ' available'}
                          checked={d.available}
                          onChange={(e) =>
                            change((x) => (x.drivers[i].available = e.target.checked))
                          }
                        />
                      </td>
                      <td>
                        <button
                          className="square"
                          aria-label={'Remove ' + d.name}
                          disabled={b.drivers.length === 1}
                          onClick={() => change((x) => x.drivers.splice(i, 1))}
                        >
                          <Trash2 />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className="add"
              disabled={b.drivers.length >= limits.drivers}
              onClick={() =>
                change((x) => {
                  const id = fresh(x.drivers, 'd')
                  x.drivers.push({
                    id,
                    name: 'New volunteer ' + (Number(id.slice(1)) + 1),
                    capacity: 10,
                    available: true,
                    minutes: Object.fromEntries(x.shelters.map((s) => [s.id, 20])),
                  })
                })
              }
            >
              <Plus /> Add volunteer ({b.drivers.length}/{limits.drivers})
            </button>
          </>
        )}
        {tab === 2 && (
          <>
            <p>
              Enter minutes including pickup, before fog delay. Shaded times miss closing after
              delay.
            </p>
            <div className="scroll">
              <table className="inputs times">
                <thead>
                  <tr>
                    <th>Volunteer</th>
                    {b.shelters.map((s) => (
                      <th key={s.id}>{s.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.drivers.map((d, i) => (
                    <tr key={d.id}>
                      <td>{d.name}</td>
                      {b.shelters.map((s) => (
                        <td
                          data-name={s.name}
                          key={s.id}
                          className={d.minutes[s.id] + b.delay > s.closes ? 'late' : ''}
                        >
                          <Num
                            value={d.minutes[s.id]}
                            max={limits.minutes}
                            label={d.name + ' to ' + s.name}
                            set={(v) => change((x) => (x.drivers[i].minutes[s.id] = v))}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <p className="hint">
          New trips default to 20 min. Review trip times before running a custom plan.
        </p>
      </div>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <div className="dialogFoot">
        <button
          className="link"
          onClick={() => {
            B(structuredClone(original))
            E('')
          }}
        >
          <RotateCcw /> Reset sample
        </button>
        <button className="btn" onClick={close}>
          Cancel
        </button>
        <button className="btn primary" onClick={run}>
          <Play fill="currentColor" /> Run optimizer
        </button>
      </div>
    </Dialog>
  )
}
