import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allocate, nearestFirst } from '../src/engine/allocate.ts'
import { applyIncident, previewIncident, type Incident } from '../src/engine/incident.ts'
import type { Plan, Trip } from '../src/engine/model.ts'
import { scenarios, type Scenario } from '../src/scenarios.ts'

const [delhi, puzzle] = scenarios
const cancellation = { kind: 'cancelDriver', driver: 'd1' } as const

test('guided demo starts with the same twenty blankets and two drivers for both plans', () => {
  assert.deepEqual(nearestFirst(puzzle).trips, [
    { driver: 'd0', shelter: 's0', quantity: 10, eta: 8 },
  ])
  assert.deepEqual(allocate(puzzle).trips, [
    { driver: 'd0', shelter: 's1', quantity: 10, eta: 18 },
    { driver: 'd1', shelter: 's0', quantity: 10, eta: 12 },
  ])
  assert.equal(puzzle.stock, 20)
  assert.equal(puzzle.drivers[1].minutes.s1, 30)
  assert.equal(puzzle.shelters[1].closes, 20)
})

test('Delhi recovers 25 blankets over the four surviving trips after Kabir cancels', () => {
  const { before, unchanged, surviving, lost, after, delta, changes } = previewIncident(
    delhi,
    cancellation,
  )
  assert.deepEqual(
    [before.delivered, surviving, unchanged.delivered, after.delivered, delta],
    [120, 90, 90, 115, 25],
  )
  assert.deepEqual([before.remaining, unchanged.remaining, after.remaining], [0, 30, 5])
  assert.deepEqual(lost, [{ driver: 'd1', shelter: 's2', quantity: 30, eta: 16 }])
  assert.equal(unchanged.trips.length, 4)
  assert.deepEqual(unchanged.coverage, { s0: 40, s1: 35, s2: 0, s3: 9, s4: 6 })
  assert.deepEqual(after.byPriority, [40, 65, 10])
  assert.deepEqual(after.coverage, { s0: 40, s1: 35, s2: 30, s3: 10, s4: 0 })
  assert.deepEqual(
    changes.map(({ driver, old, current }) => [
      driver.name,
      old?.shelter,
      current?.shelter,
      current?.quantity,
    ]),
    [
      ['Kabir Singh', 's2', undefined, undefined],
      ['Arjun Rao', 's3', 's2', 20],
      ['Neha Verma', 's4', 's2', 10],
      ['Dev Patel', undefined, 's3', 10],
    ],
  )
})

test('ETA exactly at closing stays valid and one more minute drops only the late trip', () => {
  const fog = previewIncident(puzzle, { kind: 'delay', minutes: 2 })
  assert.deepEqual(
    fog.kept.map((t) => t.eta),
    [20, 14],
  )
  assert.equal(fog.unchanged.minutes, 34)
  assert.equal(fog.changes.length, 0)
  assert.equal(fog.surviving, 20)
  const earlier = previewIncident(
    fog.next,
    { kind: 'closeEarly', shelter: 's1', minutes: 1 },
    fog.after,
  )
  assert.equal(earlier.next.delay, 2)
  assert.deepEqual(
    earlier.next.shelters.map((s) => s.closes),
    [20, 19],
  )
  assert.equal(earlier.surviving, 10)
  assert.deepEqual(earlier.lost, [{ driver: 'd0', shelter: 's1', quantity: 10, eta: 20 }])
  assert.equal(earlier.unchanged.minutes, 14)
  assert.equal(earlier.after.minutes, 10)
})

test('cancelling a standby volunteer leaves the original dispatch intact', () => {
  const r = previewIncident(delhi, { kind: 'cancelDriver', driver: 'd5' })
  assert.equal(r.next.drivers[5].available, false)
  assert.deepEqual(r.after.trips, r.before.trips)
  assert.deepEqual(r.changes, [])
  assert.equal(r.delta, 0)
  assert.deepEqual(r.lost, [])
})

test('a higher-priority assignment can reduce the total relative to surviving trips', () => {
  const b = structuredClone(puzzle)
  b.stock = 11
  b.shelters[0].priority = 'Critical'
  b.shelters[0].need = 1
  // Kabir can reach North only. Without him Asha must give up Lake to cover North.
  const r = previewIncident(b, cancellation)
  assert.deepEqual(r.unchanged.byPriority, [0, 10, 0])
  assert.deepEqual(r.after.byPriority, [1, 0, 0])
  assert.equal(r.delta, -9)
  assert.equal(r.after.remaining, 10)
})

test('previewing each event preserves the original scenario, cached plan and event', () => {
  const batch = structuredClone(delhi)
  const plan = allocate(batch)
  for (const event of [
    cancellation,
    { kind: 'delay', minutes: 8 },
    { kind: 'closeEarly', shelter: 's2', minutes: 35 },
  ] as const) {
    const initial = structuredClone({ batch, plan, event })
    const r = previewIncident(batch, event, plan)
    assert.deepEqual({ batch, plan, event }, initial)
    assert.deepEqual(r.before, initial.plan)
    assert.equal(r.next.stock, initial.batch.stock)
    assert.deepEqual(r.after, allocate(r.next))
  }
})

test('event validation rejects missing, repeated, malformed and out-of-range changes', () => {
  const batch = applyIncident({ ...puzzle, delay: 119 }, cancellation)
  const invalid = [
    null,
    undefined,
    [],
    {},
    'delay',
    { kind: 'newType', minutes: 1 },
    cancellation,
    { kind: 'cancelDriver', driver: 'missing' },
    { kind: 'cancelDriver', driver: 'd0', minutes: 1 },
    { kind: 'delay' },
    { kind: 'delay', minutes: 1, stock: 600 },
    { kind: 'delay', minutes: 2 },
    { kind: 'closeEarly', shelter: 'missing', minutes: 1 },
    { kind: 'closeEarly', shelter: 's1', minutes: 21 },
    { kind: 'closeEarly', shelter: 's1', minutes: 2, driver: 'd1' },
    ...[0, -1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '1', true].flatMap((minutes) => [
      { kind: 'delay', minutes },
      { kind: 'closeEarly', shelter: 's1', minutes },
    ]),
  ]
  for (const event of invalid)
    assert.throws(() => previewIncident(batch, event as Incident), /Invalid disruption/)
  assert.equal(applyIncident(batch, { kind: 'delay', minutes: 1 }).delay, 120)
  assert.equal(
    applyIncident(batch, { kind: 'closeEarly', shelter: 's1', minutes: 20 }).shelters[1].closes,
    0,
  )
})

// Work only from the old schedule and its slack. No call to applyIncident,
// summarize or a second optimizer is used to calculate the expected survivor plan.
function checkSurvivors(batch: Scenario, before: Plan, event: Incident) {
  const kept: Trip[] = [],
    lost: Trip[] = []
  const coverage = Object.fromEntries(batch.shelters.map((s) => [s.id, 0]))
  const byPriority = [0, 0, 0]
  let minutes = 0,
    delivered = 0
  for (const trip of before.trips) {
    const s = batch.shelters.find((site) => site.id === trip.shelter)!
    const slack = s.closes - trip.eta
    const cancelled = event.kind === 'cancelDriver' && trip.driver === event.driver
    const earlier = event.kind === 'closeEarly' && s.id === event.shelter ? event.minutes : 0
    const delay = event.kind === 'delay' ? event.minutes : 0
    const updated = { ...trip, eta: trip.eta + delay }
    if (cancelled || earlier + delay > slack) {
      lost.push(updated)
      continue
    }
    kept.push(updated)
    minutes += updated.eta
    delivered += trip.quantity
    byPriority[s.priority === 'Critical' ? 0 : s.priority === 'High' ? 1 : 2] += trip.quantity
    coverage[s.id] += trip.quantity
  }
  const r = previewIncident(batch, event, before)
  assert.deepEqual(r.unchanged, {
    trips: kept,
    coverage,
    minutes,
    delivered,
    byPriority,
    remaining: batch.stock - delivered,
    examined: 0,
  })
  assert.deepEqual(r.kept, kept)
  assert.deepEqual(r.lost, lost)
  assert.equal(r.surviving, delivered)
  assert.equal(r.delta, r.after.delivered - delivered)
  assert.equal(r.after.remaining + r.after.delivered, batch.stock)
}

test('surviving schedules match an independent slack calculation over all three examples', (t) => {
  let checked = 0
  for (const sample of scenarios) {
    for (const stock of [0, 1, 19, sample.stock, 600]) {
      for (const delay of [sample.delay, sample.delay + 3]) {
        const b = { ...sample, stock, delay }
        const original = allocate(b)
        function verify(event: Incident) {
          checkSurvivors(b, original, event)
          checked++
        }
        for (const d of b.drivers) verify({ kind: 'cancelDriver', driver: d.id })
        for (let minutes = 1; minutes <= 120 - delay; minutes++) verify({ kind: 'delay', minutes })
        for (const s of b.shelters) {
          for (let minutes = 1; minutes <= s.closes; minutes++)
            verify({ kind: 'closeEarly', shelter: s.id, minutes })
        }
      }
    }
  }
  t.diagnostic(checked + ' disruption previews checked')
})
