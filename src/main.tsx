import { useMemo, useState, useEffect, useRef } from 'react'
import { CloudTab } from './Cloud.tsx'
import { returning, returningBatch, cloudEnabled } from './cloud/client.ts'
import { Cloud, Workflow, Undo2 } from 'lucide-react'
import { Demo } from './Demo.tsx'
import { Replan, type Preview } from './Replan.tsx'
import { describeIncident } from './engine/incident.ts'
import { createRoot } from 'react-dom/client'
import {
  TriangleAlert,
  LayoutDashboard,
  ChartNoAxesCombined,
  History,
  CircleHelp,
  SlidersHorizontal,
  Download,
  Layers,
  ChevronRight,
  Package,
  Users,
  Clock3,
  House,
  CircleCheck,
  ArrowRight,
  ArrowUpRight,
  Route,
  Play,
  Check,
} from 'lucide-react'
import { access } from './engine/access.ts'
import { scenarios } from './scenarios.ts'
import type { Scenario } from './scenarios.ts'
import { allocate, nearestFirst } from './engine/allocate.ts'
import { historyKey, historyLimit, loadHistory, type Run } from './history.ts'
import { Editor } from './Editor.tsx'
import { Comparison, Guide, Why } from './Insights.tsx'
import type { Result } from './Insights.tsx'
import { Choose, sum, initials, tone } from './ui.tsx'
import { CityMap } from './CityMap.tsx'
import { download } from './export.ts'
import './style.css'

const tabs = ['Dispatch', 'Compare', 'History', 'Cloud']
const icons = [LayoutDashboard, ChartNoAxesCombined, History, Cloud]
function Header({ tab, set, help }: { tab: number; set: (n: number) => void; help: () => void }) {
  return (
    <header>
      <div className="wrap bar">
        <button className="brand" aria-label="WarmLink home" onClick={() => set(0)}>
          <svg width="37" height="37" viewBox="0 0 40 40" fill="none" aria-hidden>
            <rect width="40" height="40" rx="12" fill="var(--orange)" />
            <path
              d="M7 14L12.9 27Q14 29 15 27L20 16L25 27Q26 29 27 27L33 14"
              stroke="white"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="20" cy="9.5" r="2.15" fill="#ffe1bd" />
          </svg>
          WarmLink
        </button>
        <nav>
          {tabs.map((label, i) => {
            const Icon = icons[i]
            return (
              <button key={i} aria-current={tab === i ? 'page' : undefined} onClick={() => set(i)}>
                <Icon />
                {label}
              </button>
            )
          })}
        </nav>
        <div className="tools">
          <span className="local">
            <i />
            {cloudEnabled ? 'AWS Sydney' : 'Local demo'}
          </span>
          <button className="demo-trigger" aria-label="Guided demo" onClick={() => set(4)}>
            <Play />
            Demo
          </button>
          <button onClick={help} aria-label="How it works">
            <CircleHelp />
            <span>How it works</span>
          </button>
        </div>
      </div>
    </header>
  )
}
function Metrics({ b, p }: Result) {
  const demand = sum(b.shelters.map((s) => s.need))
  const stats = [
    [Package, 'Blankets allocated', p.delivered, demand, 'orange'],
    [
      House,
      'Shelters reached',
      Object.values(p.coverage).filter(Boolean).length,
      b.shelters.length,
      'teal',
    ],
    [
      Users,
      'Volunteers assigned',
      p.trips.length,
      b.drivers.filter((d) => d.available).length,
      'purple',
    ],
    [Clock3, 'Total trip time', p.minutes, null, 'blue'],
  ] as const
  return (
    <div className="card metrics">
      {stats.map(([Icon, label, value, of, c]) => (
        <div key={label} className="metric">
          <span className={'metricIcon ' + c}>
            <Icon size={21} />
          </span>
          <div>
            <div className="metricLabel">{label}</div>
            <div className="value">
              {value}
              <span>{of === null ? 'min' : '/ ' + of}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
function Dispatch({
  r,
  select,
  compare,
  previous,
}: {
  r: Result
  select: (index: number, initialDriver?: string) => void
  compare: () => void
  previous?: Result['p']
}) {
  const { b, p } = r,
    unmet = sum(b.shelters.map((s) => s.need)) - p.delivered
  return (
    <>
      <Metrics {...r} />
      <div className="split">
        <CityMap key={b.name} batch={b} plan={p} previous={previous} onSelect={select} />
        <section className="card allocation">
          <div className="panelTop">
            <h2>Shelter allocation</h2>
            <span className={'shortage' + (!unmet ? ' good' : '')}>
              {unmet ? unmet + ' unmet' : 'All needs met'}
            </span>
          </div>
          <div className="list">
            {b.shelters.map((s, j) => {
              const amt = p.coverage[s.id],
                { warning } = access(b, s)
              return (
                <button
                  key={s.id}
                  className={'shelter ' + tone(s.priority)}
                  onClick={() => select(j)}
                >
                  <span className="ordinal">{j + 1}</span>
                  <span className="info">
                    <span className="spread">
                      <strong>{s.name}</strong>
                      <span className="ratio">
                        {amt} <span>/ {s.need}</span>
                      </span>
                    </span>
                    <span className="track">
                      <span style={{ width: (amt / s.need) * 100 + '%' }} />
                    </span>
                    <span className="line">
                      <span className="level">{s.priority}</span>
                      <span>·</span>Closes in {s.closes} min
                      {warning && (
                        <span className="risk">
                          <TriangleAlert />
                          {warning}
                        </span>
                      )}
                    </span>
                  </span>
                  <ChevronRight />
                </button>
              )
            })}
          </div>
        </section>
      </div>
      <section className="card assignment">
        <div className="panelTop">
          <h2>Volunteer assignments</h2>
          <span className="count">{p.trips.length}</span>
          <button className="link" onClick={compare}>
            <ChartNoAxesCombined /> Compare plans <ArrowUpRight />
          </button>
        </div>
        {p.trips.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Volunteer</th>
                  <th>Destination</th>
                  <th>Blankets</th>
                  <th>Trip time</th>
                  <th>Arrival</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {p.trips.map((t) => {
                  const j = b.shelters.findIndex((x) => x.id === t.shelter),
                    s = b.shelters[j]
                  const i = b.drivers.findIndex((x) => x.id === t.driver),
                    d = b.drivers[i]
                  return (
                    <tr key={d.id}>
                      <td>
                        <span className="person">
                          <span className={'avatar a' + (i % 5)}>{initials(d.name)}</span>
                          {d.name}
                        </span>
                      </td>
                      <td data-name="To">
                        <span className={'destination ' + tone(s.priority)}>
                          <i />
                          {s.name}
                        </span>
                      </td>
                      <td data-name="Load">
                        {t.quantity} <span className="muted">/ {d.capacity}</span>
                      </td>
                      <td data-name="Trip">{t.eta} min</td>
                      <td>
                        <span className="good check">
                          <Check />
                          {s.closes - t.eta ? s.closes - t.eta + ' min early' : 'At closing'}
                        </span>
                      </td>
                      <td>
                        <button
                          className="why"
                          aria-label={'Details for ' + d.name + ' to ' + s.name}
                          onClick={() => select(j, d.id)}
                        >
                          Details <ChevronRight />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            No feasible trips. Check stock, driver availability and closing times in Edit inputs.
          </div>
        )}
      </section>
      <div className="caption">
        <Route /> {p.remaining} blankets left at the hub · {b.delay} min fog delay per trip ·
        Simulated travel times
      </div>
    </>
  )
}
function App() {
  const [history, H] = useState(() => loadHistory())
  const memoryOnly = useRef(false)
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (!memoryOnly.current && (event.key === historyKey || event.key === null)) H(loadHistory())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const [batch, B] = useState<Scenario>(() => returningBatch() ?? history[0]?.batch ?? scenarios[0])
  const [replan, showReplan] = useState(false)
  const [last, setLast] = useState<{ batch: Scenario; result: Preview; label: string } | null>(null)
  const [tab, T] = useState(returning ? 3 : location.hash === '#demo' ? 4 : 0),
    [help, G] = useState(false),
    [edit, E] = useState(false),
    [detail, setDetail] = useState<{ index: number; initialDriver?: string } | null>(null)
  const [message, M] = useState(''),
    [confirm, C] = useState(false)
  const r = useMemo(
    () => ({ b: batch, p: allocate(batch), baseline: nearestFirst(batch) }),
    [batch],
  )
  const original = scenarios.find((s) => s.name === batch.name)!
  // Saved runs are copies. Compare the actual inputs so a reloaded preset
  // stays recognizable and its edited version can be reset in one selection.
  const edited = JSON.stringify(batch) !== JSON.stringify(original)
  const sampleLabel = edited ? batch.name + ' · edited' : batch.name
  const sampleOptions = scenarios.map((s) => s.name)
  if (edited) sampleOptions.unshift(sampleLabel)
  function navigate(t: number) {
    try {
      window.history.replaceState(
        null,
        '',
        location.pathname + (t === 4 ? '#demo' : t === 3 ? '#cloud' : ''),
      )
    } catch {
      /* A file preview may not allow rewriting the URL. */
    }
    T(t)
    C(false)
    M('')
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    const syncRoute = () => {
      setDetail(null)
      E(false)
      G(false)
      showReplan(false)
      navigate(location.hash === '#demo' ? 4 : location.hash === '#cloud' ? 3 : 0)
    }
    window.addEventListener('hashchange', syncRoute)
    return () => window.removeEventListener('hashchange', syncRoute)
  }, [])
  function persist(items: Run[]) {
    H(items)
    try {
      localStorage.setItem(historyKey, JSON.stringify(items))
      memoryOnly.current = false
    } catch {
      memoryOnly.current = true
      M(
        items.length
          ? 'Storage unavailable. Runs will stay in memory for this session.'
          : 'History cleared in memory only. The browser could not update saved runs.',
      )
    }
  }
  function run(b: Scenario, announce = true) {
    navigate(tab === 1 && !edit ? 1 : 0)
    B(b)
    setLast(null)
    E(false)
    if (announce)
      M('Plan updated · ' + b.stock + ' blankets in stock · ' + b.delay + ' min fog delay')
    const previous = memoryOnly.current ? history : loadHistory(history)
    persist([{ batch: b, at: Date.now() }, ...previous].slice(0, historyLimit))
  }
  const input = () => {
    setDetail(null)
    E(true)
  }
  return (
    <>
      <Header tab={tab} set={navigate} help={() => G(true)} />
      <main className="wrap">
        {tab === 4 ? (
          <Demo
            exit={() => navigate(0)}
            explore={() => {
              setLast(null)
              B(scenarios[0])
              navigate(0)
              showReplan(true)
            }}
          />
        ) : tab === 3 ? (
          <CloudTab batch={batch} />
        ) : (
          <>
            <div className="pageTop">
              <div className="heading">
                <h1>{['Dispatch planner', 'Compare plans', 'Run history'][tab]}</h1>
                {!tab && (
                  <span className="status">
                    <CircleCheck />
                    Optimized
                  </span>
                )}
              </div>
              {tab !== 2 ? (
                <div className="actions dispatch-actions">
                  <Choose
                    label="Sample scenario"
                    icon={<Layers />}
                    items={sampleOptions}
                    value={sampleLabel}
                    set={(name) => {
                      const sample = scenarios.find((s) => s.name === name)
                      if (sample) run(sample)
                    }}
                  />
                  <button className="btn" aria-label="Export CSV" onClick={() => download(r)}>
                    <Download />
                    Export CSV
                  </button>
                  <button className={tab === 0 ? 'btn' : 'btn primary'} onClick={input}>
                    <SlidersHorizontal /> Edit inputs
                  </button>
                  {tab === 0 && (
                    <button className="btn primary" onClick={() => showReplan(true)}>
                      <Workflow />
                      Replan
                    </button>
                  )}
                </div>
              ) : (
                !!history.length && (
                  <div className="actions">
                    {confirm ? (
                      <>
                        <button className="btn" onClick={() => C(false)}>
                          Cancel
                        </button>
                        <button
                          className="btn primary"
                          onClick={() => {
                            persist([])
                            C(false)
                          }}
                        >
                          Clear all saved runs
                        </button>
                      </>
                    ) : (
                      <button className="btn" onClick={() => C(true)}>
                        Clear history
                      </button>
                    )}
                  </div>
                )
              )}
            </div>
            {message && (
              <div className="notice" role="status">
                {message}
                <button onClick={() => M('')}>Dismiss</button>
              </div>
            )}
            {tab === 0 && last && (
              <div className="notice incident-notice" role="status">
                <div>
                  <strong>{last.label}</strong> · {last.result.surviving} blankets on surviving
                  trips → {last.result.after.delivered} after replanning.{' '}
                  <span>Map labels show changes from the original plan.</span>
                </div>
                <button onClick={() => run(last.batch)}>
                  <Undo2 />
                  Undo
                </button>
              </div>
            )}
            {tab === 0 && (
              <Dispatch
                r={r}
                select={(index, initialDriver) => setDetail({ index, initialDriver })}
                previous={last?.result.before}
                compare={() => navigate(1)}
              />
            )}
            {tab === 1 && <Comparison {...r} back={() => navigate(0)} />}
            {tab === 2 && (
              <div className="card history">
                <div className="panelTop">
                  <h2>Recent runs</h2>
                  <span className="count">
                    {history.length} / {historyLimit}
                  </span>
                </div>
                {!history.length && (
                  <div className="empty">
                    <History size={30} />
                    <h3>No runs saved yet</h3>
                    <p>
                      Change a sample or run the optimizer in Edit inputs to save a plan on this
                      device.
                    </p>
                    <button className="btn primary" onClick={input}>
                      <Play /> Edit inputs
                    </button>
                  </div>
                )}
                {history.map(({ batch: b, at }, i) => (
                  <button
                    className="historyRow"
                    key={i}
                    onClick={() => {
                      B(b)
                      setLast(null)
                      navigate(0)
                    }}
                  >
                    <span>
                      <strong>{b.name}</strong>
                      <span>{new Date(at).toLocaleString('en-IN')}</span>
                    </span>
                    <span>
                      {b.stock} blankets · {b.shelters.length} shelters · {b.delay} min delay
                    </span>
                    <span className="link">
                      Open <ArrowRight />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </main>
      {replan && (
        <Replan
          batch={batch}
          close={() => showReplan(false)}
          confirm={(event, result) => {
            showReplan(false)
            run(result.next, false)
            setLast({ batch, result, label: describeIncident(batch, event) })
          }}
        />
      )}
      {help && <Guide close={() => G(false)} />}
      {detail && <Why {...r} {...detail} close={() => setDetail(null)} edit={input} />}
      {edit && <Editor data={batch} original={original} close={() => E(false)} save={run} />}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
