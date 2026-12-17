import { allocate, nearestFirst } from '../src/engine/allocate.ts'
import { scenarios } from '../src/scenarios.ts'
import { csv } from '../src/export.ts'
let seed = 121735677
function rnd(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return Math.floor((seed * n) / 4294967296)
}
const specialNames = [
  'foo',
  'छत्र ABC',
  '🧑🏽‍🚒 Volunteer',
  '李伟',
  'Gopal Kumar',
  'A, B and "C"',
  'a;b',
  '=hidden',
  '+110',
  '@word',
  '-9',
  'ज़ोया',
  'NaN',
]
const cases = structuredClone(scenarios)
for (let i = 0; i < 250; i++) {
  const b = structuredClone(scenarios[0])
  b.shelters.length = 1 + rnd(5)
  b.drivers.length = 1 + rnd(6)
  b.delay = rnd(8)
  b.stock = rnd(210)
  b.shelters.forEach((s, j) => {
    s.name = specialNames[rnd(specialNames.length)] + ' ' + j
    s.need = rnd(100) + 1
    s.closes = rnd(28) + 9
  })
  b.drivers.forEach((d, j) => {
    d.name = specialNames[rnd(specialNames.length)] + ' ' + j
    d.available = !!rnd(4)
    d.capacity = rnd(19) + 1
  })
  cases.push(b)
}
for (const b of cases) {
  const p = allocate(b),
    baseline = nearestFirst(b)
  console.log(JSON.stringify({ b, p, baseline, out: csv({ b, p, baseline }) }))
}
