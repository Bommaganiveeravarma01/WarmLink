import { limits, validate, type Plan, type Trip } from './model.ts'
import { allocate, summarize } from './allocate.ts'
import type { Scenario } from '../scenarios.ts'
import type { Claim } from '../cloud/remaining.ts'

export type Incident =
  | { kind: 'cancelDriver'; driver: string }
  | { kind: 'delay'; minutes: number }
  | { kind: 'closeEarly'; shelter: string; minutes: number }

function invalid(): never {
  throw new Error('Invalid disruption.')
}

// The same validation runs for the local preview and the authoritative AWS write.
export function applyIncident(batch: Scenario, incident: Incident): Scenario {
  validate(batch)
  if (!incident || typeof incident !== 'object' || Array.isArray(incident)) invalid()
  const fields = Object.keys(incident)
  function exact(...names: string[]) {
    if (fields.length !== names.length || !names.every((name) => fields.includes(name))) invalid()
  }
  if (incident.kind === 'cancelDriver') {
    exact('kind', 'driver')
    if (!batch.drivers.some((d) => d.id === incident.driver && d.available)) invalid()
    return {
      ...batch,
      drivers: batch.drivers.map((d) =>
        d.id === incident.driver ? { ...d, available: false } : d,
      ),
    }
  }
  if (!Number.isSafeInteger(incident.minutes) || incident.minutes < 1) invalid()
  if (incident.kind === 'delay') {
    exact('kind', 'minutes')
    const delay = batch.delay + incident.minutes
    if (delay > limits.delay) invalid()
    return { ...batch, delay }
  }
  if (incident.kind === 'closeEarly') {
    exact('kind', 'shelter', 'minutes')
    if (!batch.shelters.some((s) => s.id === incident.shelter && s.closes >= incident.minutes))
      invalid()
    return {
      ...batch,
      shelters: batch.shelters.map((s) =>
        s.id === incident.shelter ? { ...s, closes: s.closes - incident.minutes } : s,
      ),
    }
  }
  return invalid()
}

// Reserved loads remain held. Their estimated arrival must still be on time.
// A delivery is historical and must never be undone by a new weather event.
export function conflict(next: Scenario, claims: Claim[]): string | undefined {
  for (const claim of claims) {
    const d = next.drivers.find((x) => x.id === claim.driver)!
    const s = next.shelters.find((x) => x.id === claim.shelter)!
    if (!d.available)
      return claim.status === 'delivered'
        ? d.name + ' has already delivered.'
        : 'Release the reservation for ' + d.name + ' before cancelling.'
    if (claim.status === 'reserved' && d.minutes[s.id] + next.delay > s.closes)
      return (
        d.name +
        ' would miss closing at ' +
        s.name +
        '. Release that reservation or reduce the change.'
      )
  }
}

export function describeIncident(b: Scenario, event: Incident) {
  switch (event.kind) {
    case 'delay':
      return 'Fog adds ' + event.minutes + ' min per trip'
    case 'cancelDriver':
      return b.drivers.find((d) => d.id === event.driver)!.name + ' cancels'
    case 'closeEarly':
      return (
        b.shelters.find((s) => s.id === event.shelter)!.name +
        ' closes ' +
        event.minutes +
        ' min earlier'
      )
  }
}

// Compare to the plan left intact after dropping newly infeasible trips.
// New ETAs include the extra delay. The old assignments never gain extra cargo.
export function previewIncident(batch: Scenario, event: Incident, before: Plan = allocate(batch)) {
  const next = applyIncident(batch, event)
  const after = allocate(next)
  const kept: Trip[] = [],
    lost: Trip[] = []
  for (const t of before.trips) {
    const d = next.drivers.find((x) => x.id === t.driver)!
    const s = next.shelters.find((x) => x.id === t.shelter)!
    const eta = d.minutes[s.id] + next.delay
    const group = d.available && eta <= s.closes ? kept : lost
    group.push({ ...t, eta })
  }
  const unchanged = summarize(next, kept, 0)
  const surviving = unchanged.delivered
  const changes = batch.drivers.flatMap((d) => {
    const old = before.trips.find((t) => t.driver === d.id)
    const current = after.trips.find((t) => t.driver === d.id)
    if (old?.shelter === current?.shelter && old?.quantity === current?.quantity) return []
    return [{ driver: d, old, current }]
  })
  return {
    before,
    next,
    after,
    unchanged,
    surviving,
    kept,
    lost,
    changes,
    delta: after.delivered - surviving,
  }
}
