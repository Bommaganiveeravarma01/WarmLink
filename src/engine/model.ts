export const priorities = ['Critical', 'High', 'Standard'] as const
export type Priority = (typeof priorities)[number]
export interface Shelter {
  id: string
  name: string
  need: number
  priority: Priority
  closes: number // remaining minutes, inclusive
}
export interface Driver {
  id: string
  name: string
  capacity: number
  available: boolean
  minutes: Record<string, number> // hub-to-door time including pickup, keyed by shelter
}
export interface Batch {
  stock: number
  delay: number
  shelters: Shelter[]
  drivers: Driver[]
}
export interface Trip {
  driver: string
  shelter: string
  quantity: number
  eta: number
}
export interface Plan {
  trips: Trip[]
  delivered: number
  byPriority: number[]
  minutes: number
  coverage: Record<string, number>
  remaining: number
  examined: number
}
export const limits = {
  shelters: 6,
  drivers: 7,
  need: 100,
  capacity: 100,
  stock: 600,
  minutes: 720,
  delay: 120,
}
export function validate(batch: Batch): void {
  function check(condition: unknown, msg: string): asserts condition {
    if (!condition) throw new Error(msg)
  }
  function integer(n: number, min: number, max: number, field: string) {
    check(
      Number.isInteger(n) && n >= min && n <= max,
      field + ' must be a whole number from ' + min + ' to ' + max + '.',
    )
  }
  function records(list: (Driver | Shelter)[], max: number, field: string) {
    check(
      Array.isArray(list) && list.length <= max,
      'Expected a list of at most ' + max + ' ' + field + '.',
    )
    const ids = new Set<string>()
    for (const x of list) {
      check(
        x && typeof x.id === 'string' && /^[a-zA-Z0-9-]{1,40}$/.test(x.id) && !ids.has(x.id),
        'Invalid or duplicate ID in ' + field + '.',
      )
      check(
        typeof x.name === 'string' &&
          x.name.trim().length > 0 &&
          x.name.length <= 48 &&
          !/[\u0000-\u001F]/.test(x.name),
        'Enter a name of 1–48 characters for each entry in ' + field + '.',
      )
      ids.add(x.id)
    }
  }
  check(batch && typeof batch === 'object', 'Expected a dispatch batch.')
  integer(batch.stock, 0, limits.stock, 'Stock')
  integer(batch.delay, 0, limits.delay, 'Delay')
  records(batch.shelters, limits.shelters, 'shelters')
  records(batch.drivers, limits.drivers, 'drivers')
  for (const s of batch.shelters) {
    integer(s.need, 1, limits.need, s.name + ' demand')
    integer(s.closes, 0, limits.minutes, s.name + ' closing time')
    check(priorities.includes(s.priority), 'Unknown priority for ' + s.name + '.')
  }
  for (const d of batch.drivers) {
    integer(d.capacity, 1, limits.capacity, d.name + ' capacity')
    check(typeof d.available === 'boolean', 'Missing availability for ' + d.name + '.')
    check(
      d.minutes && typeof d.minutes === 'object' && !Array.isArray(d.minutes),
      'Missing route times for ' + d.name + '.',
    )
    for (const s of batch.shelters) {
      check(
        Object.hasOwn(d.minutes, s.id),
        'Missing trip time from ' + d.name + ' to ' + s.name + '.',
      )
      integer(d.minutes[s.id], 1, limits.minutes, d.name + ' to ' + s.name)
    }
  }
}
