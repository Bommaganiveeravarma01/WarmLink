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

test('reject damaged Base64, invalid UTF-8 and non-boolean encoding flags', async () => {
  const good = Buffer.from(event.body).toString('base64')
  const bytes = Buffer.from(event.body)
  bytes[bytes.indexOf('Asha')] = 255
  for (const body of [good + '!bad', bytes.toString('base64')]) {
    assert.equal((await handler({ ...event, body, isBase64Encoded: true })).statusCode, 400)
  }
  const wrong = { ...event, body: good, isBase64Encoded: 'false' }
  // @ts-expect-error Simulated untyped input from an external event.
  assert.equal((await handler(wrong)).statusCode, 400)
})
test('request size limit applies to encoded UTF-8 bytes, inclusive at 64 KiB', async () => {
  const boundary = event.body.replace('Asha', 'Aśha').padEnd(65535)
  assert.equal(Buffer.byteLength(boundary), 65536)
  assert.equal((await handler({ ...event, body: boundary })).statusCode, 200)
  assert.equal((await handler({ ...event, body: boundary + ' ' })).statusCode, 413)
  for (const n of [49152, 49153]) {
    const body = Buffer.from(event.body.padEnd(n)).toString('base64')
    assert.equal(
      (await handler({ ...event, body, isBase64Encoded: true })).statusCode,
      n === 49152 ? 200 : 413,
    )
  }
  assert.equal((await handler({ ...event, version: '1.0' })).statusCode, 400)
  assert.equal((await handler({ ...event, body: undefined })).statusCode, 400)
})
test('late, unavailable and under-capacity drivers yield separate warnings', () => {
  const b = structuredClone(scenarios[1])
  const s = b.shelters[0]
  s.need = 21
  assert.equal(access(b, s).warning, 'Limited capacity')
  b.delay = 20
  assert.equal(access(b, s).warning, 'No on-time driver')
  b.drivers.forEach((d) => (d.available = false))
  assert.equal(access(b, s).warning, 'No volunteers available')
})
test('a multi-driver CSV counts shelter totals once and preserves unserved rows', () => {
  const b = structuredClone(scenarios[1])
  b.shelters[0].need = 17
  b.shelters[1].closes = 0
  const p = allocate(b)
  const rows = csv({ b, p, baseline: nearestFirst(b) })
    .split('\r\n')
    .slice(1)
    .map((row) => row.slice(1, -1).split('","'))
  assert.equal(rows.length, 3)
  assert.equal(
    rows.reduce((n, row) => n + Number(row[10]), 0),
    17,
  )
  assert.equal(
    rows.reduce((n, row) => n + Number(row[4]), 0),
    27,
  )
  assert.deepEqual(rows[2].slice(4, 7), ['10', '0', '10'])
})
