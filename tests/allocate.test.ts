import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allocate, nearestFirst } from '../src/engine/allocate.ts'
import type { Batch, Plan } from '../src/engine/model.ts'
import { scenarios } from '../src/scenarios.ts'

// Independent enumerator: branch over every legal shipment size, including idle.
// No production candidate ordering, marginal costs, priority constants or pruning.
function exhaustive(b: Batch) {
  let best: number[] = []
  const loads = b.shelters.map(() => 0)
  function walk(i: number, left: number, minutes: number, trips: number) {
    if (i === b.drivers.length) {
      const value = measure(b, loads, minutes, trips)
      if (!best.length || better(value, best)) best = value
      return
    }
    walk(i + 1, left, minutes, trips)
    const v = b.drivers[i]
    if (!v.available) return
    b.shelters.forEach((s, k) => {
      const arrival = v.minutes[s.id] + b.delay
      if (arrival > s.closes) return
      for (let n = 1; n <= v.capacity && n <= left && loads[k] + n <= s.need; n++) {
        loads[k] += n
        walk(i + 1, left - n, minutes + arrival, trips + 1)
        loads[k] -= n
      }
    })
  }
  walk(0, b.stock, 0, 0)
  return best
}
function measure(b: Batch, loads: number[], minutes: number, count: number) {
  const totals = [0, 0, 0]
  let loss = 0
  b.shelters.forEach((s, j) => {
    totals[s.priority === 'Critical' ? 0 : s.priority === 'High' ? 1 : 2] += loads[j]
    loss += (s.need - loads[j]) ** 2 / s.need
  })
  return [...totals, -loss, -minutes, -count]
}
function better(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-9) return a[i] > b[i]
  return false
}
function audit(b: Batch, p: Plan) {
  const remaining = new Map(b.drivers.filter((x) => x.available).map((d) => [d.id, d]))
  const loads = b.shelters.map(() => 0)
  let time = 0,
    stock = b.stock
  for (const t of p.trips) {
    const v = remaining.get(t.driver)
    assert.ok(v)
    assert.ok(remaining.delete(t.driver))
    const j = b.shelters.findIndex((s) => s.id === t.shelter)
    assert.ok(j >= 0)
    assert.ok(t.quantity > 0 && Number.isInteger(t.quantity) && t.quantity <= v.capacity)
    assert.equal(t.eta, v.minutes[t.shelter] + b.delay)
    assert.ok(t.eta <= b.shelters[j].closes)
    time += t.eta
    stock -= t.quantity
    loads[j] += t.quantity
    assert.ok(loads[j] <= b.shelters[j].need)
  }
  b.shelters.forEach((s, i) => assert.equal(loads[i], p.coverage[s.id]))
  assert.ok(stock >= 0)
  assert.equal(b.stock - stock, p.delivered)
  assert.equal(stock, p.remaining)
  assert.equal(time, p.minutes)
  const outcome = measure(b, loads, time, p.trips.length)
  assert.deepEqual(outcome.slice(0, 3), p.byPriority)
  return outcome
}
test('last two trips: nearest-first strands Lake, swapping covers both', () => {
  const b = scenarios[1]
  assert.equal(nearestFirst(b).delivered, 10)
  assert.deepEqual(allocate(b).trips, [
    { driver: 'd0', shelter: 's1', quantity: 10, eta: 18 },
    { driver: 'd1', shelter: 's0', quantity: 10, eta: 12 },
  ])
})
test('deadline is inclusive, including the fog penalty', () => {
  assert.equal(allocate({ ...scenarios[1], delay: 2 }).delivered, 20)
  assert.equal(allocate({ ...scenarios[1], delay: 3 }).delivered, 10)
  assert.equal(allocate({ ...scenarios[1], delay: 13 }).delivered, 0)
})
test('Delhi: critical before volume, then comparable coverage for the last two sites', () => {
  const b = scenarios[0],
    p = allocate(b)
  assert.deepEqual(p.coverage, { s0: 40, s1: 35, s2: 30, s3: 9, s4: 6 })
  assert.equal(p.minutes, 88)
  assert.equal(nearestFirst(b).coverage.s0, 0)
  assert.equal(p.remaining, 0)
  const alt = structuredClone(b)
  alt.drivers[0].available = false
  assert.equal(allocate(alt).coverage.s0, 0)
})
test('one critical unit beats a full truck of standard demand under the stated policy', () => {
  const b = structuredClone(scenarios[1])
  b.drivers.pop()
  b.shelters[0].priority = 'Standard'
  b.shelters[1].priority = 'Critical'
  b.shelters[1].need = 1
  assert.deepEqual(allocate(b).coverage, { s0: 0, s1: 1 })
})
test('split a single request across vehicles without splitting a driver', () => {
  const b = structuredClone(scenarios[1])
  b.shelters.pop()
  b.shelters[0].need = 17
  assert.equal(allocate(b).trips.length, 2)
  assert.equal(allocate(b).coverage.s0, 17)
})
test('all presets produce deterministic, feasible outputs without mutating inputs', () => {
  for (const b of scenarios) {
    const original = structuredClone(b)
    for (const solver of [allocate, nearestFirst]) {
      const p = solver(b)
      audit(b, p)
      assert.deepEqual(p, solver(b))
      assert.deepEqual(b, original)
    }
  }
})
test('idle scenarios, no stock, no drivers, no requests', () => {
  for (const override of [{ stock: 0 }, { shelters: [] }, { drivers: [] }, { delay: 120 }]) {
    const b = { ...scenarios[0], ...override }
    const p = allocate(b)
    audit(b, p)
    assert.equal(p.trips.length, 0)
  }
})
test('reject corrupt input before dispatch', () => {
  for (const stock of [-1, NaN, 0.1, 601]) assert.throws(() => allocate({ ...scenarios[0], stock }))
  const b = structuredClone(scenarios[1])
  b.drivers[0].id = b.drivers[1].id
  assert.throws(() => allocate(b), /duplicate/)
  b.drivers[0].id = 'new'
  delete b.drivers[0].minutes.s0
  assert.throws(() => allocate(b), /Missing trip time/)
  b.drivers[0].minutes.s0 = 0
  assert.throws(() => allocate(b), /whole number/)
})
test('1,000 seeded small cases match an independent exhaustive optimizer on every objective', () => {
  let seed = 17122026
  function pick(n: number) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return Math.floor((seed * n) / 2 ** 32)
  }
  for (let trial = 0; trial < 1000; trial++) {
    const b: Batch = { stock: pick(15), delay: pick(4), shelters: [], drivers: [] }
    const n = 1 + pick(4),
      m = 1 + pick(4)
    for (let j = 0; j < m; j++)
      b.shelters.push({
        id: 's' + j,
        name: 'Site ' + j,
        need: 1 + pick(7),
        closes: 3 + pick(12),
        priority: pick(2) ? 'High' : pick(2) ? 'Standard' : 'Critical',
      })
    for (let i = 0; i < n; i++)
      b.drivers.push({
        id: 'd' + i,
        name: 'Driver ' + i,
        capacity: 1 + pick(5),
        available: !!pick(6),
        minutes: Object.fromEntries(b.shelters.map((s) => [s.id, 1 + pick(10)])),
      })
    const target = exhaustive(b)
    const actual = audit(b, allocate(b))
    assert.ok(
      actual.every((v, k) => Math.abs(v - target[k]) < 1e-9),
      JSON.stringify({ trial, b, target, actual }),
    )
    audit(b, nearestFirst(b))
  }
})
test('upper size limit: 7 drivers, 6 sites, no time restrictions', () => {
  const b = structuredClone(scenarios[0])
  b.shelters.push({ ...b.shelters[0], id: 's5' })
  b.drivers.push({ ...structuredClone(b.drivers[0]), id: 'd6' })
  b.shelters.forEach((s) => {
    s.need = 100
    s.closes = 720
    s.priority = 'High'
  })
  b.drivers.forEach((d) => {
    d.capacity = 40
    d.minutes.s5 = 45
  })
  b.stock = 280
  const p = allocate(b)
  audit(b, p)
  assert.equal(p.delivered, 280)
  assert.deepEqual(
    Object.values(p.coverage).sort((a, b) => a - b),
    [40, 40, 40, 40, 40, 80],
  )
})

test('all 58,320 two-driver grids with three ETA classes and every priority pair match exhaustive search', () => {
  let checked = 0
  for (const a of ['Critical', 'High', 'Standard'] as const)
    for (const c of ['Critical', 'High', 'Standard'] as const)
      for (let grid = 0; grid < 81; grid++)
        for (let dims = 0; dims < 16; dims++) {
          const time = (edge: number) => 1 + (Math.floor(grid / 3 ** edge) % 3)
          const size = (index: number) => 1 + ((dims >> index) & 1)
          const b: Batch = {
            stock: 0,
            delay: 0,
            shelters: [
              { id: 'a', name: 'East', priority: a, need: size(0), closes: 2 },
              { id: 'b', name: 'West', priority: c, need: size(1), closes: 2 },
            ],
            drivers: [0, 1].map((i) => ({
              id: 'd' + i,
              name: 'Driver ' + i,
              available: true,
              capacity: size(2 + i),
              minutes: { a: time(2 * i), b: time(2 * i + 1) },
            })),
          }
          for (b.stock = 0; b.stock <= 4; b.stock++) {
            const target = exhaustive(b)
            const actual = audit(b, allocate(b))
            if (actual.some((x, i) => x !== target[i]))
              assert.fail(JSON.stringify({ b, actual, target }))
            checked++
          }
        }
  assert.equal(checked, 58320)
})

test('lower total driver minutes win at equal volume and fairness, then fewer trips break a time tie', () => {
  const b = structuredClone(scenarios[1])
  b.shelters = b.shelters.slice(0, 1)
  b.drivers[0].capacity = 5
  b.drivers[1].capacity = 5
  b.drivers.push({ id: 'd2', name: 'Ravi', minutes: { s0: 20 }, available: true, capacity: 10 })
  assert.deepEqual(
    allocate(b).trips.map((t) => t.driver),
    ['d2'],
  )
  b.drivers[0].minutes.s0 = 7
  assert.deepEqual(
    allocate(b).trips.map((t) => t.driver),
    ['d0', 'd1'],
  )
})
test('reordering the inputs leaves the full objective unchanged even for equal travel times', () => {
  for (const input of scenarios) {
    const b = structuredClone(input)
    const before = audit(b, allocate(b))
    b.shelters.reverse()
    b.drivers.reverse()
    const after = audit(b, allocate(b))
    assert.ok(before.every((v, i) => Math.abs(after[i] - v) < 1e-9))
  }
})
