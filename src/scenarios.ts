import type { Batch, Priority } from './engine/model.ts'

export interface Scenario extends Batch {
  name: string
  hub: string
}
function example(
  name: string,
  hub: string,
  stock: number,
  sites: [string, number, Priority, number][],
  team: [string, number, number[]][],
): Scenario {
  const shelters = sites.map(([name, need, priority, closes], j) => ({
    id: 's' + j,
    name,
    need,
    priority,
    closes,
  }))
  const drivers = team.map(([name, capacity, mins], i) => ({
    id: 'd' + i,
    name,
    capacity,
    available: true,
    minutes: Object.fromEntries(shelters.map((s, j) => [s.id, mins[j]])),
  }))
  return { name, hub, stock, delay: 0, shelters, drivers }
}

export const scenarios = [
  example(
    'Delhi winter drive',
    'Central hub',
    120,
    [
      ['Kashmere Gate', 40, 'Critical', 25],
      ['Yamuna Pushta', 35, 'High', 32],
      ['Karol Bagh', 30, 'High', 35],
      ['Daryaganj', 20, 'Standard', 45],
      ['Civil Lines', 15, 'Standard', 40],
    ],
    [
      ['Asha Mehta', 40, [18, 24, 14, 30, 28]],
      ['Kabir Singh', 30, [27, 22, 16, 23, 32]],
      ['Riya Sharma', 35, [29, 21, 28, 16, 27]],
      ['Arjun Rao', 20, [32, 29, 20, 14, 26]],
      ['Neha Verma', 15, [28, 26, 27, 25, 19]],
      ['Dev Patel', 10, [35, 38, 36, 33, 30]],
    ],
  ),
  example(
    'Last two deliveries',
    'Collection hub',
    20,
    [
      ['North shelter', 10, 'High', 20],
      ['Lake shelter', 10, 'High', 20],
    ],
    [
      ['Asha', 10, [8, 18]],
      ['Kabir', 10, [12, 30]],
    ],
  ),
  example(
    'Heavy fog',
    'Night depot',
    90,
    [
      ['Kashmere Gate', 25, 'Critical', 20],
      ['Yamuna Pushta', 30, 'Critical', 24],
      ['Karol Bagh', 20, 'High', 32],
      ['Daryaganj', 25, 'Standard', 42],
    ],
    [
      ['Asha Mehta', 25, [13, 21, 18, 16]],
      ['Kabir Singh', 25, [23, 25, 20, 24]],
      ['Riya Sharma', 20, [19, 18, 16, 19]],
      ['Arjun Rao', 20, [19, 23, 15, 17]],
    ],
  ),
]
scenarios[2].delay = 8

// Keep a route attached to its synthetic shelter when another row is removed.
// The editor gives each site an s0…s5 ID. Reserve those slots before mapping
// older records that used custom IDs, so two sites never share one position.
export function mapSlots(shelters: Scenario['shelters']) {
  const slots = shelters.map((s) => (/^s[0-5]$/.test(s.id) ? Number(s.id.slice(1)) : -1))
  const reserved = new Set(slots)
  let next = 0
  return slots.map((slot) => {
    if (slot >= 0) return slot
    while (reserved.has(next)) next++
    return next++
  })
}
