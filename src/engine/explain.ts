import { access } from './access.ts'
import { previewIncident } from './incident.ts'
import type { Scenario } from '../scenarios.ts'
import { priorities, type Batch, type Plan } from './model.ts'

// Evaluate the original unmet-demand penalty. The product of at most six
// demands (each <= 100) clears every denominator and keeps the sum <= 6e14.
// Exact integer comparison matters for ties between different fill patterns.
function imbalance(batch: Batch, plan: Plan) {
  const scale = batch.shelters.reduce((m, s) => m * s.need, 1)
  return batch.shelters.reduce(
    (sum, s) => sum + (s.need - plan.coverage[s.id]) ** 2 * (scale / s.need),
    0,
  )
}

function decidingFactor(batch: Batch, plan: Plan, next: Plan) {
  const tier = plan.byPriority.findIndex((n, i) => n !== next.byPriority[i])
  if (tier >= 0) {
    const count = plan.byPriority[tier] - next.byPriority[tier]
    return {
      factor: priorities[tier],
      reason:
        priorities[tier] +
        '-priority coverage drops by ' +
        count +
        (count === 1 ? ' blanket.' : ' blankets.'),
    }
  }
  if (imbalance(batch, plan) !== imbalance(batch, next))
    return {
      factor: 'balance',
      reason: 'Priority totals stay the same, but coverage is less evenly balanced.',
    }
  if (plan.minutes !== next.minutes) {
    const minutes = next.minutes - plan.minutes
    return {
      factor: 'minutes',
      reason:
        'Priority totals and balance hold. Travel takes ' +
        minutes +
        ' extra driver ' +
        (minutes === 1 ? 'minute.' : 'minutes.'),
    }
  }
  if (plan.trips.length !== next.trips.length) {
    const trips = next.trips.length - plan.trips.length
    return {
      factor: 'trips',
      reason:
        'The same priority totals, balance and travel time require ' +
        trips +
        (trips === 1 ? ' extra trip.' : ' extra trips.'),
    }
  }
  return {
    factor: 'tie',
    reason: 'Both plans tie on priority totals, balance, travel time and trip count.',
  }
}

// Compare the chosen optimum with one optimal replan after this driver drops
// out. Preserve all demands and stock so the objectives remain comparable.
export function withoutVolunteer(batch: Scenario, plan: Plan, driverId: string) {
  const trip = plan.trips.find((t) => t.driver === driverId)
  if (!trip) throw new Error('Choose a volunteer assigned to this plan.')
  const { after: next } = previewIncident(batch, { kind: 'cancelDriver', driver: driverId }, plan)
  const changes = batch.shelters
    .filter((s) => plan.coverage[s.id] !== next.coverage[s.id])
    .map(({ id, name }) => ({ id, name, before: plan.coverage[id], after: next.coverage[id] }))

  const arrivals = next.trips.filter((t) => t.shelter === trip.shelter)
  const moves = arrivals.flatMap((t) => {
    const from = plan.trips.find((a) => a.driver === t.driver)?.shelter
    if (from === trip.shelter) return []
    return [
      {
        name: batch.drivers.find((d) => d.id === t.driver)!.name,
        from: batch.shelters.find((s) => s.id === from)?.name,
        quantity: t.quantity,
        eta: t.eta,
      },
    ]
  })
  return { next, changes, moves, ...decidingFactor(batch, plan, next) }
}

// Explain a seemingly slower choice only when a faster alternative could
// carry the whole load and is the sole on-time driver for another assignment.
export function fasterOption(batch: Batch, plan: Plan, shelterId: string) {
  const trips = plan.trips.filter((t) => t.shelter === shelterId)
  if (trips.length !== 1) return
  const trip = trips[0]
  const assigned = batch.drivers.find((d) => d.id === trip.driver)!
  const site = batch.shelters.find((s) => s.id === shelterId)!
  const candidates = access(batch, site)
    .eligible.filter(
      (d) => d.capacity >= trip.quantity && d.minutes[site.id] + batch.delay < trip.eta,
    )
    .sort((a, b) => a.minutes[site.id] - b.minutes[site.id])
  for (const d of candidates) {
    const otherId = plan.trips.find((t) => t.driver === d.id)?.shelter
    const other = batch.shelters.find((s) => s.id === otherId)
    if (other && access(batch, other).eligible.length === 1) {
      const gap = trip.eta - d.minutes[site.id] - batch.delay
      return (
        d.name +
        ' could arrive here ' +
        gap +
        (gap === 1 ? ' minute' : ' minutes') +
        ' before ' +
        assigned.name +
        '. Only ' +
        d.name +
        ' can reach ' +
        other.name +
        ' by closing.'
      )
    }
  }
}
