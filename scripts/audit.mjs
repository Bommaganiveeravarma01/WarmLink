// WarmLink independent audit. No solver helpers or test constants.
// node scripts/audit.mjs [case-count]
import { strict as assert } from 'node:assert'
import { allocate, nearestFirst } from '../src/engine/allocate.ts'
import { scenarios } from '../src/scenarios.ts'
import { performance } from 'node:perf_hooks'

function oracle(b) {
  // Lexicographic score encoded exactly as a single signed arbitrary precision integer.
  // At most 7 drivers and 5,040 total minutes make 8*minutes + trip count < 48,000.
  // Product denominator represents every squared unmet-demand fraction exactly.
  // Total weighted loss <= 600 and counts per tier <= 600, so a radix of 601
  // separates those objectives without relying on the production LCM or comparator.
  const den = b.shelters.reduce((z, x) => z * BigInt(x.need), 1n)
  const priority = { Critical: 601n * 601n, High: 601n, Standard: 1n }
  const reward = (site, quantity) =>
    (priority[site.priority] * BigInt(quantity) * (601n * den) -
      BigInt((site.need - quantity) ** 2) * (den / BigInt(site.need))) *
    48000n
  const penalty = (time, trips) => BigInt(time * 8 + trips)
  const totalCapacity = b.drivers.reduce((n, d) => n + d.capacity, 0)
  const totalNeed = b.shelters.reduce((n, s) => n + s.need, 0)
  // If stock can cover all carries, subsets should always take their maximum load.
  const unlimited = b.stock >= Math.min(totalCapacity, totalNeed)

  // DP over shelters, recording best possible score for every used driver mask and stock quantity.
  // All positive load sizes on legal subsets are feasible from cardinality to total vehicle capacity.
  const N = 1 << b.drivers.length,
    S = unlimited ? 1 : b.stock + 1
  let state = new Array(N * S)
  state[0] = 0n
  for (const site of b.shelters) {
    const next = new Array(N * S)
    const gains = Array.from({ length: site.need + 1 }, (_, i) => reward(site, i))
    for (let subset = 0; subset < N; subset++) {
      let low = 0,
        high = 0,
        cost = 0,
        valid = true
      for (const [i, d] of b.drivers.entries()) {
        if (!(subset & (1 << i))) continue
        if (!d.available || d.minutes[site.id] > site.closes - b.delay) {
          valid = false
          break
        }
        low++
        high += d.capacity
        cost += d.minutes[site.id] + b.delay
      }
      if (!valid) continue
      high = Math.min(site.need, high, b.stock)
      if (high < low) continue
      const tripCount = low
      if (unlimited) low = high
      const score = gains.map((n) => n - penalty(cost, tripCount))
      for (let used = 0; used < N; used++) {
        if (used & subset) continue
        for (let prev = 0; prev < S; prev++) {
          const prevScore = state[used * S + prev]
          if (prevScore === undefined) continue
          const limit = Math.min(high, b.stock - prev)
          const offset = (used | subset) * S + prev
          for (let q = low; q <= limit; q++) {
            const k = unlimited ? offset : offset + q
            const value = prevScore + score[q]
            if (next[k] === undefined || value > next[k]) next[k] = value
          }
        }
      }
    }
    state = next
  }
  const opt = state.reduce((best, v) => (best === undefined || v > best ? v : best), undefined)
  function check(p) {
    const load = b.shelters.map(() => 0)
    let count = 0,
      minutes = 0
    const dispatched = new Set()
    for (const t of p.trips) {
      const d = b.drivers.find((a) => a.id === t.driver)
      const j = b.shelters.findIndex((a) => a.id === t.shelter)
      assert.ok(d?.available && j >= 0 && !dispatched.has(d.id))
      dispatched.add(d.id)
      assert.ok(Number.isInteger(t.quantity) && t.quantity > 0 && t.quantity <= d.capacity)
      assert.equal(t.eta, d.minutes[t.shelter] + b.delay)
      assert.ok(t.eta <= b.shelters[j].closes)
      minutes += t.eta
      load[j] += t.quantity
      count += t.quantity
    }
    assert.ok(count <= b.stock)
    assert.equal(count, p.delivered)
    assert.equal(minutes, p.minutes)
    assert.equal(b.stock - count, p.remaining)
    const tiers = { Critical: 0, High: 0, Standard: 0 }
    let score = -penalty(minutes, p.trips.length)
    for (const [j, s] of b.shelters.entries()) {
      assert.ok(load[j] <= s.need)
      assert.equal(p.coverage[s.id], load[j])
      tiers[s.priority] += load[j]
      score += reward(s, load[j])
    }
    assert.deepEqual(Object.values(tiers), p.byPriority)
    return score
  }
  return { opt, check }
}
// Reconsider all legal pairs after every assignment, scanning in input order.
// Explicit tie order matches a stable shortest-time-first traversal.
function greedyTrips(b) {
  const result = []
  const need = b.shelters.map((s) => s.need)
  const free = b.drivers.map((d) => d.available)
  let left = b.stock
  while (left > 0) {
    let best = null
    for (const [i, d] of b.drivers.entries()) {
      if (!free[i]) continue
      for (const [j, s] of b.shelters.entries()) {
        const eta = d.minutes[s.id] + b.delay
        if (need[j] && eta <= s.closes && (!best || eta < best.eta)) best = { i, j, eta }
      }
    }
    if (!best) break
    const { i, j, eta } = best,
      quantity = Math.min(left, b.drivers[i].capacity, need[j])
    result.push({ driver: b.drivers[i].id, shelter: b.shelters[j].id, eta, quantity })
    free[i] = false
    need[j] -= quantity
    left -= quantity
  }
  return result
}

let seed = 0x2837acb9
function r(n) {
  seed ^= seed << 13
  seed ^= seed >>> 17
  seed ^= seed << 5
  return (seed >>> 0) % n
}
function sample(idx) {
  const large = idx % 65 === 0
  const same = idx % 4 === 2
  const full = idx % 5 === 1
  const maxNeed = full || large ? 100 : idx % 3 ? 11 : 35
  const m = large ? 6 : 1 + r(6),
    n = large ? 7 : 1 + r(6),
    delay = r(121)
  const shelters = Array.from({ length: m }, (_, j) => ({
    id: ['constructor', 'toString', 'a0', '4', '-', 'a'][j],
    name: 'S' + j,
    need: large ? [97, 89, 83, 79, 73, 71][j] : 1 + r(maxNeed),
    closes: delay + 1 + r(50),
    priority: same ? 'Critical' : ['Critical', 'High', 'Standard'][r(3)],
  }))
  const drivers = Array.from({ length: n }, (_, i) => ({
    id: 'd' + i,
    name: 'D' + i,
    capacity: 1 + r(maxNeed),
    available: large || Boolean(r(9)),
    minutes: Object.fromEntries(
      shelters.map((s) => [s.id, r(4) === 0 ? s.closes - delay : 1 + r(40)]),
    ),
  }))
  return { stock: full ? 600 : large ? 1 + r(80) : r(40), delay, shelters, drivers }
}
let worst = 0,
  evaluated = 0,
  full = 0,
  larger = 0,
  better = 0,
  delta = 0,
  flipped = 0,
  total = 0
const checkCase = (b) => {
  const t0 = performance.now()
  const p = allocate(b)
  const t1 = performance.now()
  worst = Math.max(worst, t1 - t0)
  const { opt, check } = oracle(b)
  const found = check(p)
  if (found !== opt) console.log({ b: JSON.stringify(b), p, found, opt })
  assert.equal(found, opt)
  const baseline = nearestFirst(b)
  assert.deepEqual(baseline.trips, greedyTrips(b))
  const greedy = check(baseline)
  assert.ok(greedy <= found)
  if (greedy < found) better++
  if (p.delivered < baseline.delivered) flipped++
  if (p.delivered > baseline.delivered) delta++
  total++
  if (b.drivers.length === 7 && b.shelters.length === 6) full++
  if (b.drivers.length > 4 || b.shelters.length > 4) larger++
  evaluated += p.examined
}
for (const b of scenarios) checkCase(b)
for (let i = 0; i < Number(process.argv[2] ?? 10000); i++) checkCase(sample(i))
console.log({
  matchingBatches: total,
  atMaxDimensions: full,
  beyondFourByFour: larger,
  betterObjectiveThanBaseline: better,
  moreBlanketsThanBaseline: delta,
  fewerBlanketsThanBaseline: flipped,
  completedSearchLeaves: evaluated,
  slowestProductionMs: worst,
})
