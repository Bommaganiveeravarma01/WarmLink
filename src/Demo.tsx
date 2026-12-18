import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  Check,
  Clock3,
  Play,
  UserRoundMinus,
  X,
} from 'lucide-react'
import { CityMap } from './CityMap.tsx'
import { scenarios } from './scenarios.ts'
import { allocate, nearestFirst } from './engine/allocate.ts'
import { previewIncident } from './engine/incident.ts'
import { Dialog, Title } from './ui.tsx'
import { TripChanges } from './Replan.tsx'

export function Demo({ exit, explore }: { exit: () => void; explore: () => void }) {
  const [step, setStep] = useState(0)
  const [detail, select] = useState(-1)
  const { simple, greedy, optimal, delhi, r } = useMemo(() => {
    const [delhi, simple] = scenarios
    const r = previewIncident(delhi, { kind: 'cancelDriver', driver: 'd1' })
    return { simple, greedy: nearestFirst(simple), optimal: allocate(simple), delhi, r }
  }, [])
  const slides = [
    {
      title: 'The nearest trip leaves Lake short',
      name: 'Nearest first',
      next: 'Swap the drivers',
      icon: Clock3,
      plan: greedy,
      b: simple,
      previous: undefined,
      text: 'Asha reaches North in 8 minutes. That leaves Kabir with a 30-minute trip to Lake, which closes in 20. Half the blankets stay behind.',
    },
    {
      title: 'Save the only route to Lake',
      name: 'WarmLink',
      next: 'Simulate a cancellation',
      icon: ArrowRightLeft,
      plan: optimal,
      b: simple,
      previous: greedy,
      text: 'Send Asha to Lake in 18 minutes and Kabir to North in 12. Both shelters receive their full requests with the same stock and volunteers.',
    },
    {
      title: 'Kabir cancels his trip',
      name: 'Without replanning',
      next: 'Replan the remaining trips',
      icon: UserRoundMinus,
      plan: r.unchanged,
      b: r.next,
      previous: r.before,
      text: 'Now try the Delhi winter drive. Kabir was taking 30 blankets to Karol Bagh. His cancellation leaves four other trips in place and a high-priority shelter uncovered.',
    },
    {
      title: r.delta + ' blankets recovered',
      name: 'After replanning',
      next: 'Try another disruption',
      icon: Check,
      plan: r.after,
      b: r.next,
      previous: r.unchanged,
      text: 'Arjun and Neha cover Karol Bagh. Dev takes over Daryaganj. Critical and High requests are filled, but Civil Lines loses six blankets. Five remain at the hub.',
    },
  ]
  const { title, name, next, icon: Icon, b, plan, previous, text } = slides[step]
  const other = step < 2 ? greedy : step === 2 ? r.before : r.unchanged
  const target = step < 2 ? simple.stock : delhi.stock
  const site = b.shelters[detail]
  function go(n: number) {
    setStep(n)
    select(-1)
    window.scrollTo(0, 0)
  }
  return (
    <>
      <div className="spread demo-head">
        <div>
          <div className="demo-kicker">
            <Play />
            Guided demo · {step + 1} of {slides.length}
          </div>
          <h1>{b.name}</h1>
        </div>
        <button className="btn" onClick={exit}>
          <X />
          Exit demo
        </button>
      </div>
      <div className="split story">
        <CityMap key={step} batch={b} plan={plan} previous={previous} onSelect={select} />
        <section className="card story-side" aria-live="polite">
          <div className="story-steps" aria-label="Demo steps">
            {slides.map((item, i) => (
              <button
                key={item.title}
                aria-label={item.title}
                aria-current={step === i ? 'step' : undefined}
                onClick={() => go(i)}
                className={i <= step ? 'seen' : ''}
              />
            ))}
          </div>
          <div className="story-tag">
            <Icon />
            {name}
          </div>
          <h2>{title}</h2>
          <p>{text}</p>
          <div className="story-totals">
            <div className="spread">
              <strong>Blankets on time</strong>
              <b>
                {plan.delivered} <small>/ {target} in stock</small>
              </b>
            </div>
            <div className="story-track">
              <span style={{ width: (100 * plan.delivered) / target + '%' }} />
            </div>
            {step > 0 && (
              <small>
                {step === 1
                  ? 'Nearest first'
                  : step === 2
                    ? 'Before cancellation'
                    : 'Without replanning'}{' '}
                · {other.delivered} on time
              </small>
            )}
          </div>
          <div className="story-buttons">
            <button
              aria-label="Previous step"
              disabled={step === 0}
              className="btn"
              onClick={() => go(step - 1)}
            >
              <ArrowLeft />
            </button>
            <button className="btn primary" onClick={() => (step === 3 ? explore() : go(step + 1))}>
              {next}
              <ArrowRight />
            </button>
          </div>
        </section>
      </div>
      {step === 3 ? (
        <section className="card demo-changes">
          <h2>How the trips changed</h2>
          <TripChanges result={r} />
        </section>
      ) : (
        <div className="caption">
          Simulated trips · Select a shelter on the map to inspect this step.
        </div>
      )}
      {site && (
        <Dialog label="Demo shelter" close={() => select(-1)}>
          <Title title={site.name} close={() => select(-1)} />
          <div className="details">
            <p>
              {site.priority} priority · Closes in {site.closes} min
            </p>
            <h3>
              {plan.coverage[site.id]} of {site.need} blankets planned
            </h3>
            {b.drivers.map((d) => {
              const trip = plan.trips.find((t) => t.driver === d.id)
              const eta = d.minutes[site.id] + b.delay
              return (
                <p key={d.id}>
                  <strong>{d.name}</strong> ·{' '}
                  {!d.available
                    ? 'Unavailable'
                    : trip?.shelter === site.id
                      ? trip.quantity + ' blankets · ' + eta + ' min'
                      : eta > site.closes
                        ? eta + ' min · too late'
                        : trip
                          ? 'Assigned to ' + b.shelters.find((s) => s.id === trip.shelter)!.name
                          : 'Standby'}
                </p>
              )
            })}
          </div>
        </Dialog>
      )}
    </>
  )
}
