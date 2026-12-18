import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scenarios, type Scenario } from '../src/scenarios.ts'
import { allocate } from '../src/engine/allocate.ts'
import { withoutVolunteer, fasterOption } from '../src/engine/explain.ts'

test('North gets the slower volunteer because only Asha can reach Lake', () => {
  const b = { ...scenarios[1], delay: 2 } // Lake is still reachable at 20 minutes
  const plan = allocate(b)
  assert.equal(
    fasterOption(b, plan, 's0'),
    'Asha could arrive here 4 minutes before Kabir. Only Asha can reach Lake shelter by closing.',
  )
  const { next, changes, moves, factor } = withoutVolunteer(b, plan, 'd1')
  assert.equal(factor, 'High')
  assert.deepEqual(next.coverage, { s0: 10, s1: 0 })
  assert.deepEqual(changes, [{ id: 's1', name: 'Lake shelter', before: 10, after: 0 }])
  assert.deepEqual(moves, [{ name: 'Asha', from: 'Lake shelter', quantity: 10, eta: 10 }])
})

test('the sole-driver explanation requires enough capacity and a genuinely unique route', () => {
  for (const mutate of [
    (b: Scenario) => (b.drivers[0].capacity = 9),
    (b: Scenario) => (b.drivers[1].minutes.s1 = 20),
    (b: Scenario) => (b.drivers[1].minutes.s0 = 8),
    (b: Scenario) => (b.delay = 3),
    (b: Scenario) => (b.stock = 0),
  ]) {
    const b = structuredClone(scenarios[1])
    mutate(b)
    assert.equal(fasterOption(b, allocate(b), 's0'), undefined)
  }
})

test('priority loss and total loss can differ after a cancellation', () => {
  const b = structuredClone(scenarios[0])
  const p = allocate(b)
  const before = structuredClone({ b, p })
  const { factor, next, reason } = withoutVolunteer(b, p, 'd0')
  assert.equal(factor, 'Critical')
  assert.equal(reason, 'Critical-priority coverage drops by 40 blankets.')
  assert.equal(p.delivered - next.delivered, 20)
  assert.deepEqual(next.byPriority, [0, 65, 35])
  assert.deepEqual({ b, p }, before)
  assert.throws(() => withoutVolunteer(b, p, 'd5'), /assigned/)
})

test('at equal priority totals, losing an even split matters before travel time', () => {
  const b = structuredClone(scenarios[1])
  b.stock = 10
  const p = allocate(b)
  assert.deepEqual(p.coverage, { s0: 5, s1: 5 })
  const { factor, next } = withoutVolunteer(b, p, 'd1')
  assert.equal(factor, 'balance')
  assert.deepEqual(next.coverage, { s0: 10, s1: 0 })
  assert.ok(p.minutes > next.minutes)
})

test('standby replacement preserves coverage but costs 19 driver minutes', () => {
  const b = scenarios[0],
    p = allocate(b)
  const { factor, next, moves, changes } = withoutVolunteer(b, p, 'd3')
  assert.equal(factor, 'minutes')
  assert.equal(next.minutes - p.minutes, 19)
  assert.deepEqual(changes, [])
  assert.deepEqual(moves, [{ name: 'Dev Patel', from: undefined, quantity: 9, eta: 33 }])
})

test('trip count breaks travel ties and equal alternatives stay tied', () => {
  const b = structuredClone(scenarios[1])
  b.shelters.pop()
  b.drivers[1].capacity = 5
  b.drivers[1].minutes.s0 = 4
  b.drivers.push({ ...b.drivers[1], id: 'd2', name: 'Sam' })
  const p = allocate(b)
  assert.equal(p.trips.length, 1)
  const { factor, next, moves } = withoutVolunteer(b, p, 'd0')
  assert.equal(factor, 'trips')
  assert.equal(next.minutes, p.minutes)
  assert.equal(moves.length, 2)
  b.drivers.push({ ...b.drivers[0], id: 'd3', name: 'Taylor' })
  const tie = allocate(b)
  const alt = withoutVolunteer(b, tie, tie.trips[0].driver)
  assert.equal(alt.factor, 'tie')
  assert.deepEqual(alt.changes, [])
})
