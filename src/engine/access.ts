import type { Batch, Shelter } from './model.ts'

// A structural warning, independent of the winning assignment. Eligible
// means on time and available, even if the person is assigned elsewhere.
export function access(b: Batch, s: Shelter) {
  const candidates = b.drivers.filter((d) => d.available)
  const eligible = candidates.filter((d) => d.minutes[s.id] + b.delay <= s.closes)
  const earliest = Math.min(...candidates.map((d) => d.minutes[s.id] + b.delay))
  const capacity = eligible.reduce((n, d) => n + d.capacity, 0)
  let warning = ''
  if (!candidates.length) warning = 'No volunteers available'
  else if (!eligible.length) warning = 'No on-time driver'
  else if (eligible.length === 1) warning = '1 eligible driver'
  else if (capacity < s.need) warning = 'Limited capacity'
  return { eligible, earliest, capacity, warning }
}
