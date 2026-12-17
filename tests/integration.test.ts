import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handler } from '../src/handler.ts'
import { scenarios } from '../src/scenarios.ts'
import { allocate, nearestFirst } from '../src/engine/allocate.ts'
import { access } from '../src/engine/access.ts'
import { csv } from '../src/export.ts'

const event = {
  version: '2.0',
  requestContext: { http: { method: 'POST' } },
  body: JSON.stringify(scenarios[1]),
}
test('HTTP API v2 handler returns both plans for JSON and Base64', async () => {
  for (const e of [
    event,
    { ...event, isBase64Encoded: true, body: Buffer.from(event.body).toString('base64') },
  ]) {
    const r = await handler(e)
    assert.equal(r.statusCode, 200)
    assert.equal(JSON.parse(r.body).plan.delivered, 20)
    assert.equal(JSON.parse(r.body).baseline.delivered, 10)
  }
})
test('handler rejects malformed requests and excessive batches', async () => {
  for (const body of ['null', '{}', 'bad', JSON.stringify({ ...scenarios[0], stock: -1 })])
    assert.equal((await handler({ ...event, body })).statusCode, 400)
  assert.equal((await handler({ ...event, body: 'x'.repeat(65537) })).statusCode, 413)
  assert.equal(
    (await handler({ ...event, requestContext: { http: { method: 'GET' } } })).statusCode,
    405,
  )
})
test('single-driver dependency becomes zero options on cancellation', () => {
  const b = structuredClone(scenarios[0])
  const site = b.shelters[0]
  assert.deepEqual(
    access(b, site).eligible.map((d) => d.name),
    ['Asha Mehta'],
  )
  b.drivers[0].available = false
  assert.equal(access(b, site).warning, 'No on-time driver')
  assert.equal(allocate(b).coverage[site.id], 0)
})
test('exports quote embedded punctuation and neutralize formula-like names', () => {
  const b = structuredClone(scenarios[1])
  b.drivers[0].name = '=A1'
  b.shelters[0].name = 'North, "test"'
  const file = csv({ b, p: allocate(b), baseline: nearestFirst(b) })
  assert.ok(file.includes('"North, ""test"""'))
  assert.ok(file.includes('"' + "'" + '=A1"'))
  assert.equal(file.split('\r\n').length, 3)
})
