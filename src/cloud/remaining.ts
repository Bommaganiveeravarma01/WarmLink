import type { Trip } from '../engine/model.ts'
import type { Scenario } from '../scenarios.ts'

export type Claim = Trip & { status: 'reserved' | 'delivered' }
export interface State {
  batch: Scenario
  revision: number
  claims: Claim[]
}

/**
 * Derive remaining supply and demand from the original batch. Both statuses
 * consume a driver's one trip. Delivery changes status without a second debit.
 */
export function remaining({ batch, claims }: State): Scenario {
  let stock = batch.stock
  const used = new Set<string>()
  const assigned = new Map<string, number>()
  for (const trip of claims) {
    stock -= trip.quantity
    used.add(trip.driver)
    assigned.set(trip.shelter, (assigned.get(trip.shelter) ?? 0) + trip.quantity)
  }
  const shelters = batch.shelters.map((s) => ({ ...s, need: s.need - (assigned.get(s.id) ?? 0) }))
  if (stock < 0 || used.size !== claims.length || shelters.some((s) => s.need < 0))
    throw Error('Reservation totals are inconsistent.')
  return {
    ...batch,
    stock,
    shelters: shelters.filter((s) => s.need > 0),
    drivers: batch.drivers.map((d) => ({
      ...d,
      minutes: { ...d.minutes },
      available: d.available && !used.has(d.id),
    })),
  }
}
