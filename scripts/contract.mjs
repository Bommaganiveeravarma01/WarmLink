import { handler } from '../build/lambda/index.mjs'
import fs from 'node:fs'
const doc = fs.readFileSync('docs/architecture.md', 'utf8')
const payload = doc.split('```json')[1].split('```')[0].trim()
const batch = JSON.parse(payload)
const event = { version: '2.0', requestContext: { http: { method: 'POST' } }, body: payload }
const api = async (b) => await handler({ ...event, body: JSON.stringify(b) })
let passed = 0,
  failed = 0
async function probe(key, val, expected) {
  const input = structuredClone(batch)
  const keys = key.split('.')
  const last = keys.pop()
  const o = keys.reduce((r, k) => r[k], input)
  o[last] = val
  let result
  try {
    result = (await api(input)).statusCode
  } catch (e) {
    result = 'exception'
  }
  if (result !== expected) {
    console.log('Mismatch', key, val, expected, result)
    failed++
  } else passed++
}
for (const [key, lo, hi] of [
  ['stock', 0, 600],
  ['delay', 0, 120],
  ['shelters.0.closes', 0, 720],
  ['shelters.0.need', 1, 100],
  ['drivers.1.capacity', 1, 100],
  ['drivers.1.minutes.lake', 1, 720],
]) {
  for (const x of [lo, hi]) await probe(key, x, 200)
  for (const x of [undefined, '1', null, false, true, [], {}, lo - 1, hi + 1, lo + 0.5])
    await probe(key, x, 400)
}
for (const key of ['shelters.0.name', 'drivers.0.name']) {
  for (const x of ['🇮🇳', 'Asa', 'अजय', 'കോട്ടയം', 'బొమ్మగాని', 'n'.repeat(48)])
    await probe(key, x, 200)
  for (const x of [undefined, 0, '', null, {}, [], ' ', '\n', 'a'.repeat(49)])
    await probe(key, x, 400)
}
for (const key of ['shelters.0.id', 'drivers.0.id']) {
  for (const x of [undefined, 0, '', null, '_', 'proto_', '\t', '\n', 'a'.repeat(41)])
    await probe(key, x, 400)
}
for (const key of ['drivers', 'shelters']) {
  for (const x of [
    undefined,
    {},
    null,
    0,
    '',
    true,
    [null],
    [false],
    [{}],
    Array(8).fill(batch[key][0]),
  ])
    await probe(key, x, 400)
}
for (const x of ['Critical', 'High', 'Standard']) await probe('shelters.0.priority', x, 200)
for (const x of ['high', 'medium', '', 0, undefined, {}, null])
  await probe('shelters.0.priority', x, 400)
for (const x of [false, true]) await probe('drivers.0.available', x, 200)
for (const x of [undefined, 'false', 0, null, {}, []]) await probe('drivers.0.available', x, 400)
for (const x of [undefined, '1', null, [], {}, 8]) await probe('drivers.0.minutes', x, 400)
console.log({ passed, failed })
if (failed || passed !== 164) throw Error('Compiled handler contract checks failed.')
