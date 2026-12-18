import { allocate, nearestFirst } from '../src/engine/allocate.ts'
import { previewIncident } from '../src/engine/incident.ts'
import { withoutVolunteer, fasterOption } from '../src/engine/explain.ts'
import assert from 'node:assert/strict'
const tiers = ['Critical', 'High', 'Standard']
let seed = 12378945
function rand(n) {
  seed = (Math.imul(22695477, seed) + 1) >>> 0
  return Math.floor((seed / 4294967296) * n)
}
const choose = (a) => a[rand(a.length)]
const names = ['toString', 'constructor', '1', '02', 'valueOf', 'name', 'foo']
const repeated = (n, f) => Array.from({ length: n }, (_, i) => f(i))
function sample(i) {
  let stress = i % 10 === 0
  let D = stress ? 7 : rand(6)
  let S = stress ? 6 : rand(6)
  let delay = choose([0, 0, rand(6), rand(121)])
  let stock = stress ? rand(7) + 1 : rand(2) ? rand(10) : rand(30)
  let shelters = repeated(S, (j) => ({
    id: names[j],
    name: 'S' + j,
    need: stress ? [97, 83, 71, 67, 99, 89][j] : rand(6) + 1,
    closes: rand(4) ? delay + rand(12) : rand(721),
    priority: choose(tiers),
  }))
  let drivers = repeated(D, (k) => ({
    id: names[k],
    name: 'D' + k,
    capacity: stress ? rand(100) + 1 : rand(6) + 1,
    available: rand(6) > 0,
    minutes: Object.fromEntries(
      shelters.map((s) => [s.id, rand(5) ? rand(11) + 1 : rand(720) + 1]),
    ),
  }))
  return { name: 'sample', hub: 'H', shelters, drivers, delay, stock }
}
// State key = mixed-radix site loads. Each new driver can either be skipped
// or transfer any feasible positive load to exactly one site. For each key,
// the least travel time and then fewest journeys dominate other histories.
function search(b) {
  const { stock, shelters, drivers } = b
  let stride = 1
  const m = shelters.map((s) => {
    const multiplier = stride,
      base = Math.min(s.need, stock) + 1
    stride *= base
    return { multiplier, base }
  })
  let current = new Map([[0, [0, 0]]])
  for (const d of drivers) {
    if (!d.available) continue
    let next = new Map(current)
    for (const [key, [used, time]] of current) {
      if (used === stock) continue
      shelters.forEach((s, j) => {
        const eta = d.minutes[s.id] + b.delay
        if (eta > s.closes) return
        const { multiplier, base } = m[j],
          here = Math.floor(key / multiplier) % base
        const limit = Math.min(d.capacity, s.need - here, stock - used)
        const timeNext = time + 10 * eta + 1
        for (let q = 1; q <= limit; q++) {
          const keyNext = key + q * multiplier
          if ((next.get(keyNext)?.[1] ?? Infinity) > timeNext)
            next.set(keyNext, [used + q, timeNext])
        }
      })
    }
    current = next
  }
  let best
  const scale = shelters.map((s) => BigInt(s.need)).reduce((a, b) => a * b, 1n)
  for (const [key, [, time]] of current) {
    let candidate = [0, 0, 0, 0n, Math.floor(time / 10), time % 10]
    shelters.forEach((s, j) => {
      const { multiplier, base } = m[j],
        q = Math.floor(key / multiplier) % base
      candidate[tiers.indexOf(s.priority)] -= q
      candidate[3] += (BigInt(s.need - q) ** 2n * scale) / BigInt(s.need)
    })
    if (!best || better(candidate, best)) best = candidate
  }
  return best
}
function better(x, y) {
  const j = x.findIndex((a, i) => a !== y[i])
  return j >= 0 && x[j] < y[j]
}
const counts = {
  runs: 0,
  stress: 0,
  events: {},
  checked: 0,
  alternatives: 0,
  factors: {},
  unique: 0,
  netOverBaseline: 0,
}
function check(b, p, exact = true) {
  counts.checked++
  const covered = Object.fromEntries(b.shelters.map((s) => [s.id, 0])),
    used = new Set()
  let minutes = 0,
    stock = b.stock
  for (const t of p.trips) {
    const site = b.shelters.find((s) => s.id === t.shelter),
      d = b.drivers.find((x) => x.id === t.driver)
    assert.ok(site && d && d.available && !used.has(d.id))
    assert.equal(t.eta, d.minutes[site.id] + b.delay)
    assert.ok(
      t.eta <= site.closes &&
        Number.isInteger(t.quantity) &&
        t.quantity > 0 &&
        t.quantity <= d.capacity,
    )
    used.add(t.driver)
    covered[t.shelter] += t.quantity
    stock -= t.quantity
    assert.ok(stock >= 0 && covered[site.id] <= site.need)
    minutes += t.eta
  }
  assert.equal(p.minutes, minutes)
  assert.deepEqual(p.coverage, covered)
  assert.equal(p.remaining, stock)
  assert.equal(p.delivered, b.stock - stock)
  const totals = tiers.map((t) =>
    b.shelters.filter((s) => s.priority === t).reduce((z, s) => z + covered[s.id], 0),
  )
  assert.deepEqual(p.byPriority, totals)
  const denom = b.shelters.reduce((z, s) => z * BigInt(s.need), 1n)
  const cost = b.shelters.reduce(
    (z, s) => z + (BigInt((s.need - covered[s.id]) ** 2) * denom) / BigInt(s.need),
    0n,
  )
  const score = [...totals.map((x) => (x === 0 ? 0 : -x)), cost, minutes, p.trips.length]
  if (exact) assert.deepEqual(score, search(b))
  return score
}
function greedy(b) {
  const done = new Set(),
    c = Object.fromEntries(b.shelters.map((s) => [s.id, 0]))
  let left = b.stock,
    trips = []
  while (left > 0) {
    let best
    for (const d of b.drivers)
      for (const s of b.shelters) {
        if (!d.available || done.has(d.id) || c[s.id] === s.need) continue
        const eta = b.delay + d.minutes[s.id]
        if (eta <= s.closes && (!best || eta < best.eta))
          best = {
            driver: d.id,
            shelter: s.id,
            eta,
            quantity: Math.min(left, s.need - c[s.id], d.capacity),
          }
      }
    if (!best) break
    done.add(best.driver)
    left -= best.quantity
    c[best.shelter] += best.quantity
    trips.push(best)
  }
  return trips
}
for (let i = 0; i < 8000; i++) {
  const b = sample(i)
  try {
    const original = structuredClone(b)
    const p = allocate(b)
    const originalScore = check(b, p)
    const simple = nearestFirst(b)
    check(b, simple, false)
    assert.deepEqual(simple.trips, greedy(b))
    const free = b.drivers.filter((d) => d.available),
      open = b.shelters.filter((s) => s.closes > 0)
    let events = []
    if (b.delay < 120)
      events.push({ kind: 'delay', minutes: 1 + rand(Math.min(120 - b.delay, 11)) })
    if (open.length) {
      const s = choose(open)
      events.push({ kind: 'closeEarly', shelter: s.id, minutes: 1 + rand(s.closes) })
    }
    if (free.length) events.push({ kind: 'cancelDriver', driver: choose(free).id })
    for (const event of events) {
      counts.events[event.kind] = (counts.events[event.kind] || 0) + 1
      const r = previewIncident(b, event, p)
      const expected = structuredClone(original)
      switch (event.kind) {
        case 'delay':
          expected.delay += event.minutes
          break
        case 'closeEarly':
          expected.shelters.find((s) => s.id === event.shelter).closes -= event.minutes
          break
        case 'cancelDriver':
          expected.drivers.find((d) => d.id === event.driver).available = false
          break
      }
      assert.deepEqual(r.next, expected)
      const oldTrips = p.trips.map((t) => ({ ...t, eta: t.eta + expected.delay - b.delay }))
      const valid = (t) =>
        t.eta <= expected.shelters.find((s) => s.id === t.shelter).closes &&
        expected.drivers.find((d) => d.id === t.driver).available
      assert.deepEqual(r.kept, oldTrips.filter(valid))
      assert.deepEqual(
        r.lost,
        oldTrips.filter((t) => !valid(t)),
      )
      assert.deepEqual(r.unchanged.trips, r.kept)
      const survivingScore = check(expected, r.unchanged, false)
      const alt = check(expected, r.after)
      assert.ok(!better(survivingScore, alt))
      assert.equal(r.delta, r.after.delivered - r.unchanged.delivered)
      assert.equal(r.surviving, r.unchanged.delivered)
      if (r.after.delivered > p.delivered) {
        counts.netOverBaseline++
      }
    }
    for (const t of p.trips) {
      const proof = withoutVolunteer(b, p, t.driver)
      const next = structuredClone(b)
      next.drivers.find((d) => d.id === t.driver).available = false
      const alt = check(next, proof.next)
      const j = originalScore.findIndex((val, k) => val !== alt[k])
      assert.ok(j === -1 || originalScore[j] < alt[j])
      const factor = [...tiers, 'balance', 'minutes', 'trips'][j] ?? 'tie'
      assert.equal(proof.factor, factor)
      counts.factors[factor] = (counts.factors[factor] || 0) + 1
      counts.alternatives++
      const dest = b.shelters.find((s) => s.id === t.shelter)
      assert.deepEqual(
        proof.changes,
        b.shelters
          .filter((s) => p.coverage[s.id] !== proof.next.coverage[s.id])
          .map((s) => ({
            id: s.id,
            name: s.name,
            before: p.coverage[s.id],
            after: proof.next.coverage[s.id],
          })),
      )
      const moved = b.drivers.filter(
        (d) =>
          proof.next.trips.some((t) => t.driver === d.id && t.shelter === dest.id) &&
          !p.trips.some((t) => t.driver === d.id && t.shelter === dest.id),
      )
      assert.equal(proof.moves.length, moved.length)
      for (const m of proof.moves) {
        const d = moved.find((d) => d.name === m.name)
        assert.ok(d)
        const from = p.trips.find((t) => t.driver === d.id)?.shelter
        assert.equal(m.from, b.shelters.find((s) => s.id === from)?.name)
        assert.equal(m.eta, d.minutes[t.shelter] + b.delay)
        assert.equal(m.quantity, proof.next.trips.find((x) => x.driver === d.id).quantity)
      }
      const text = fasterOption(b, p, t.shelter)
      if (text) {
        counts.unique++
        const driver = b.drivers.find((d) => text.startsWith(d.name + ' could'))
        assert.ok(
          driver.available &&
            driver.capacity >= t.quantity &&
            driver.minutes[t.shelter] + b.delay < t.eta,
        )
        const own = p.trips.find((t) => t.driver === driver.id)
        const originalDest = b.shelters.find((s) => s.id === own.shelter)
        assert.equal(
          free.filter((d) => d.minutes[originalDest.id] + b.delay <= originalDest.closes).length,
          1,
        )
      }
    }
    assert.deepEqual(b, original)
    counts.runs++
    counts.stress += Number(i % 10 === 0)
  } catch (error) {
    console.error('failing seed', i, JSON.stringify(b))
    throw error
  }
}
console.log(counts)
