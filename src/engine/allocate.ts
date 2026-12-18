import { priorities, validate } from './model.ts'
import type { Batch, Driver, Trip, Plan } from './model.ts'

export function summarize(batch: Batch, trips: Trip[], examined: number): Plan {
  const coverage: Record<string, number> = Object.fromEntries(batch.shelters.map((s) => [s.id, 0]))
  let minutes = 0,
    delivered = 0
  for (const t of trips) {
    minutes += t.eta
    delivered += t.quantity
    coverage[t.shelter] += t.quantity
  }
  const byPriority = priorities.map((p) =>
    batch.shelters.reduce((sum, s) => sum + (s.priority === p ? coverage[s.id] : 0), 0),
  )
  return {
    trips,
    coverage,
    minutes,
    delivered,
    byPriority,
    remaining: batch.stock - delivered,
    examined,
  }
}

function active(batch: Batch): Driver[] {
  return batch.drivers.filter((d) => d.available)
}

/** Transparent comparator: take the shortest remaining feasible trip, then repeat. */
export function nearestFirst(batch: Batch): Plan {
  validate(batch)
  const trips: Trip[] = []
  let stock = batch.stock
  const needs = batch.shelters.map((s) => s.need)
  const used = new Set<string>()
  const edges = active(batch).flatMap((d) =>
    batch.shelters.map((s, j) => ({ d, s, j, eta: d.minutes[s.id] + batch.delay })),
  )
  for (const { d, s, j, eta } of edges.sort((a, b) => a.eta - b.eta)) {
    if (!stock) break
    if (eta > s.closes || used.has(d.id) || !needs[j]) continue
    const quantity = Math.min(stock, needs[j], d.capacity)
    trips.push({ driver: d.id, shelter: s.id, quantity, eta })
    stock -= quantity
    needs[j] -= quantity
    used.add(d.id)
  }
  return summarize(batch, trips, 0)
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/**
 * One depot, one trip per available driver, integer units. Search destinations
 * exactly, then allocate cargo by increasing marginal imbalance within each tier.
 * A trip cannot split across sites (a plain flow graph would permit that).
 */
export function allocate(batch: Batch): Plan {
  validate(batch)
  const { shelters, stock, delay } = batch
  const drivers = active(batch)
  if (!stock || !drivers.length || !shelters.length) return summarize(batch, [], 1)
  const tier = shelters.map((s) => priorities.indexOf(s.priority))
  const choices = drivers.map((d) =>
    shelters
      .map((s, j) => ({ j, eta: d.minutes[s.id] + delay }))
      .filter((e) => e.eta <= shelters[e.j].closes)
      .sort((a, b) => tier[a.j] - tier[b.j] || a.eta - b.eta),
  )
  // LCM <= 100^6. All scaled costs are <= 600 * 100^6, safe integers.
  const scale = shelters.reduce((m, s) => (m / gcd(m, s.need)) * s.need, 1)
  const slots = shelters
    .flatMap((s, j) =>
      Array.from({ length: s.need }, (_, k) => ({
        j,
        unit: k + 1,
        rank: tier[j],
        cost: (2 * k + 1) * (scale / s.need),
      })),
    )
    .sort((a, b) => a.rank - b.rank || a.cost - b.cost || a.j - b.j)
  const sent = shelters.map(() => 0)
  const carrying = shelters.map(() => 0)
  const destinations = drivers.map(() => -1)
  const possible = [0, 0, 0]
  const volumes = [0, 0, 0]
  let best = [-1, -1, -1],
    balance = Infinity,
    time = Infinity,
    count = Infinity,
    examined = 0
  let bestSent: number[] = [],
    bestDest: number[] = []

  function score(minutes: number, n: number) {
    examined++
    volumes.fill(0)
    let available = stock
    // Screen out worse priority totals before doing the per-blanket work.
    for (let j = 0; j < shelters.length; j++)
      volumes[tier[j]] += Math.min(carrying[j], shelters[j].need)
    let cmp = 0
    for (let t = 0; t < 3; t++) {
      volumes[t] = Math.min(available, volumes[t])
      available -= volumes[t]
      cmp ||= volumes[t] - best[t]
      if (cmp < 0) return
    }
    sent.fill(0)
    let left = stock,
      cost = 0
    for (const slot of slots) {
      if (slot.unit > carrying[slot.j]) continue
      sent[slot.j]++
      cost += slot.cost
      if (!--left) break
    }
    if (
      !cmp &&
      (cost > balance || (cost === balance && (minutes > time || (minutes === time && n >= count))))
    )
      return
    best = volumes.slice()
    balance = cost
    time = minutes
    count = n
    bestSent = sent.slice()
    bestDest = destinations.slice()
  }

  // Upper bound: each remaining driver may hypothetically serve every eligible
  // shelter at once. Overestimating never prunes a feasible better plan.
  const suffix = Array.from({ length: drivers.length + 1 }, () => shelters.map(() => 0))
  for (let i = drivers.length - 1; i >= 0; i--) {
    suffix[i] = suffix[i + 1].slice()
    for (const { j } of choices[i]) suffix[i][j] += drivers[i].capacity
  }
  function visit(i: number, minutes: number, n: number) {
    if (i === drivers.length) {
      score(minutes, n)
      return
    }
    possible.fill(0)
    for (let j = 0; j < shelters.length; j++)
      possible[tier[j]] += Math.min(shelters[j].need, carrying[j] + suffix[i][j])
    let left = stock
    for (let t = 0; t < 3; t++) {
      const max = Math.min(left, possible[t])
      if (max < best[t]) return
      if (max > best[t]) break
      left -= max
    }
    const capacity = drivers[i].capacity
    for (const { j, eta } of choices[i]) {
      if (carrying[j] >= Math.min(stock, shelters[j].need)) continue
      carrying[j] += capacity
      destinations[i] = j
      visit(i + 1, minutes + eta, n + 1)
      carrying[j] -= capacity
    }
    destinations[i] = -1
    visit(i + 1, minutes, n)
  }
  visit(0, 0, 0)

  const trips: Trip[] = []
  for (const [i, d] of drivers.entries()) {
    const j = bestDest[i]
    if (j < 0) continue
    const quantity = Math.min(bestSent[j], d.capacity)
    // Any zero-load driver would be strictly dominated by leaving them idle.
    if (!quantity) throw Error('Internal error: redundant trip.')
    bestSent[j] -= quantity
    trips.push({
      driver: d.id,
      shelter: shelters[j].id,
      quantity,
      eta: d.minutes[shelters[j].id] + delay,
    })
  }
  return summarize(batch, trips, examined)
}
