import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { GetCommand, PutCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { Store, StoreError } from '../src/cloud/store.ts'
import { remaining } from '../src/cloud/remaining.ts'
import { dispatch } from '../src/cloud/app.ts'
import { scenarios } from '../src/scenarios.ts'

const sample = scenarios[1]
const board = 'example'
const table = 'test-boards'
const ttl = 14 * 86400

// In-memory model of the two conditional puts the store issues. Reads and writes
// copy their data so a failed write cannot change an earlier snapshot by reference.
function fixture() {
  const rows = new Map<string, { pk: string; revision: number; expiresAt: number }>()
  const counts = { writes: 0, conflicts: 0, reads: 0 }
  const client = {
    async send(command: GetCommand | PutCommand) {
      assert.equal(command.input.TableName, table)
      if (command instanceof GetCommand) {
        counts.reads++
        assert.equal(command.input.ConsistentRead, true)
        return { Item: structuredClone(rows.get(command.input.Key!.pk as string)) }
      }
      assert.ok(command instanceof PutCommand)
      const { Item, ConditionExpression, ExpressionAttributeNames, ExpressionAttributeValues } =
        command.input
      assert.ok(Item)
      const row = Item as { pk: string; revision: number; expiresAt: number }
      const prev = rows.get(row.pk)
      const now = ExpressionAttributeValues?.[':now']
      assert.equal(typeof now, 'number')
      assert.equal(row.expiresAt, Number(now) + ttl)
      let allowed: boolean
      if (ConditionExpression === 'attribute_not_exists(#pk) OR #ttl <= :now') {
        assert.deepEqual(ExpressionAttributeNames, { '#pk': 'pk', '#ttl': 'expiresAt' })
        assert.equal(row.revision, 1)
        allowed = !prev || prev.expiresAt <= Number(now)
      } else {
        assert.equal(ConditionExpression, '#rev = :expected AND #ttl > :now')
        assert.deepEqual(ExpressionAttributeNames, { '#rev': 'revision', '#ttl': 'expiresAt' })
        const expected = ExpressionAttributeValues?.[':expected']
        assert.equal(expected, row.revision - 1)
        allowed = !!prev && prev.revision === expected && prev.expiresAt > Number(now)
      }
      if (!allowed) {
        counts.conflicts++
        throw Object.assign(new Error('Conditional write rejected'), {
          name: 'ConditionalCheckFailedException',
        })
      }
      counts.writes++
      rows.set(row.pk, structuredClone(row))
      return {}
    },
  }
  const store = new Store(client as unknown as DynamoDBDocumentClient, table)
  return { store, rows, counts }
}

const error = (code: number) => (e: unknown) => e instanceof StoreError && e.statusCode === code

test('same-revision claims race at the conditional write, and the loser can refresh', async () => {
  const { store, counts } = fixture()
  await store.init(board, sample, 0)
  await assert.rejects(store.init(board, sample, 0), error(409))
  // Both callers receive independent copies of revision 1 before either commits.
  const results = await Promise.allSettled(
    ['d0', 'd1'].map((d) => store.claim(board, 1, d, 'req-' + d)),
  )
  const winner = results.findIndex((r) => r.status === 'fulfilled')
  const failures = results.filter((r) => r.status === 'rejected')
  assert.equal(failures.length, 1)
  assert.ok(error(409)(failures[0].reason))
  assert.equal(counts.conflicts, 2)
  const saved = await store.get(board)
  assert.equal(saved?.revision, 2)
  assert.equal(saved?.claims.length, 1)
  assert.equal(saved?.claims[0].driver, 'd' + winner)
  const loser = 'd' + (1 - winner)
  await assert.rejects(store.claim(board, 1, loser, 'stale'), error(409))
  const both = await store.claim(board, 2, loser, 'fresh')
  assert.equal(both.claims.length, 2)
  assert.equal(remaining(both).stock, 0)
  assert.deepEqual(remaining(both).shelters, [])
  assert.equal(counts.writes, 3)
})

test('concurrent retries commit one claim, a conflicting use of the same request ID fails', async () => {
  const { store, counts } = fixture()
  await store.init(board, sample, 0)
  const retry = () => store.claim(board, 1, 'd0', 'idempotent')
  const [a, b] = await Promise.all([retry(), retry()])
  assert.deepEqual(a, b)
  assert.equal(counts.conflicts, 1)
  assert.equal(counts.writes, 2)
  assert.equal(a.claims.length, 1)
  assert.deepEqual(await retry(), a)
  await assert.rejects(store.claim(board, 1, 'd1', 'idempotent'), error(409))
  await assert.rejects(store.claim(board, 2, 'd0', 'idempotent'), error(409))
  await assert.rejects(store.cancel(board, 1, 'd0', 'idempotent'), error(409))
  await assert.rejects(store.claim(board, 2, 'd0', 'second'), error(409))
  assert.equal(counts.writes, 2)
})

test('cancellation restores stock, volunteer and demand exactly once, including delayed retries', async () => {
  const { store, counts } = fixture()
  await store.init(board, sample, 0)
  const claimed = await store.claim(board, 1, 'd0', 'claim')
  assert.deepEqual(claimed.claims, [
    { driver: 'd0', shelter: 's1', quantity: 10, eta: 18, status: 'reserved' },
  ])
  const free = remaining(claimed)
  assert.deepEqual(free.shelters, [sample.shelters[0]])
  assert.equal(free.stock, 10)
  assert.deepEqual(
    free.drivers.map((d) => d.available),
    [false, true],
  )
  await assert.rejects(store.init(board, sample, 2), error(409))
  await assert.rejects(store.cancel(board, 1, 'd0', 'old'), error(409))
  const released = await store.cancel(board, 2, 'd0', 'release')
  assert.equal(released.revision, 3)
  assert.deepEqual(remaining(released), sample)
  assert.deepEqual(await store.claim(board, 1, 'd0', 'claim'), released)
  assert.deepEqual(await store.cancel(board, 2, 'd0', 'release'), released)
  await assert.rejects(store.cancel(board, 3, 'd0', 'repeat'), error(409))
  await assert.rejects(store.deliver(board, 3, 'd0', 'invalid'), error(409))
  assert.equal(counts.writes, 3)
})

test('delivery and cancellation cannot both commit, completed loads stay debited once', async () => {
  const { store } = fixture()
  await store.init(board, sample, 0)
  const reserved = await store.claim(board, 1, 'd0', 'hold')
  const competing = await Promise.allSettled([
    store.deliver(board, 2, 'd0', 'complete'),
    store.cancel(board, 2, 'd0', 'release'),
  ])
  assert.equal(competing.filter((r) => r.status === 'fulfilled').length, 1)
  const rejected = competing.find((r) => r.status === 'rejected')
  assert.ok(rejected && error(409)(rejected.reason))
  const state = await store.get(board)
  assert.equal(state?.revision, 3)
  if (!state.claims.length) await store.claim(board, 3, 'd0', 'reclaim')
  const done = await store.deliver(
    board,
    state.claims.length ? 2 : 4,
    'd0',
    state.claims.length ? 'complete' : 'finish',
  )
  assert.equal(done.claims[0].status, 'delivered')
  assert.deepEqual(remaining(done), remaining(reserved))
  await assert.rejects(store.cancel(board, done.revision, 'd0', 'undo'), error(409))
  await assert.rejects(store.deliver(board, done.revision, 'd0', 'again'), error(409))
  await assert.rejects(store.claim(board, done.revision, 'd0', 'reassign'), error(409))
  assert.deepEqual(await store.get(board), done)
})

test('activity renews TTL, reads do not, expired rows are invisible before physical deletion', async (t) => {
  const { store, rows } = fixture()
  let now = 1900000000
  t.mock.method(Date, 'now', () => now * 1000)
  await store.init(board, sample, 0)
  assert.equal(rows.get(board)?.expiresAt, now + ttl)
  now += ttl - 1
  assert.equal((await store.get(board))?.revision, 1)
  assert.equal(rows.get(board)?.expiresAt, now + 1)
  await store.claim(board, 1, 'd0', 'hold')
  assert.equal(rows.get(board)?.expiresAt, now + ttl)
  now += ttl
  assert.equal(await store.get(board), null)
  await assert.rejects(store.claim(board, 1, 'd0', 'hold'), error(404))
  await assert.rejects(store.cancel(board, 2, 'd0', 'cancel'), error(404))
  await assert.rejects(store.deliver(board, 2, 'd0', 'done'), error(404))
  assert.equal(rows.size, 1)
  assert.deepEqual(await store.init(board, sample, 0), { batch: sample, claims: [], revision: 1 })
})

test('a claim cannot extend an expired row when TTL elapses between read and write', async (t) => {
  const { store, counts } = fixture()
  let now = 1900000000
  t.mock.method(Date, 'now', () => now * 1000)
  await store.init(board, sample, 0)
  now += ttl - 1
  const operation = store.claim(board, 1, 'd0', 'racing')
  // Let read() validate the old timestamp, then advance before change() writes.
  await Promise.resolve()
  now++
  await assert.rejects(operation, error(409))
  assert.equal(await store.get(board), null)
  assert.equal(counts.conflicts, 1)
  assert.equal(counts.writes, 1)
})

test('an evicted receipt cannot make a stale request fresh', async () => {
  const { store, counts } = fixture()
  await store.init(board, sample, 0)
  for (let i = 1; i <= 66; i++) {
    if (i % 2) await store.claim(board, i, 'd0', 'event-' + i)
    else await store.cancel(board, i, 'd0', 'event-' + i)
  }
  await assert.rejects(store.claim(board, 1, 'd0', 'event-1'), error(409))
  assert.deepEqual(await store.cancel(board, 66, 'd0', 'event-66'), {
    batch: sample,
    revision: 67,
    claims: [],
  })
  assert.equal(counts.writes, 67)
})

test('invalid metadata, revisions, identifiers and unavailable trips cannot write inventory', async () => {
  const { store, counts } = fixture()
  for (const batch of [
    { ...sample, name: '' },
    { ...sample, hub: '\n' },
    { ...sample, stock: -1 },
    { ...sample, delay: 1.5 },
  ]) {
    await assert.rejects(store.init(board, batch, 0), error(400))
  }
  for (const n of [-1, NaN, 0.1, Number.MAX_SAFE_INTEGER])
    await assert.rejects(store.init(board, sample, n), error(400))
  await store.init(board, { ...sample, stock: 0 }, 0)
  for (const n of [-1, 0, 1.2, Number.MAX_SAFE_INTEGER])
    await assert.rejects(store.claim(board, n, 'd0', 'abc'), error(400))
  for (const id of ['', 'bad key', '-'.repeat(129)])
    await assert.rejects(store.claim(board, 1, 'd0', id), error(400))
  await assert.rejects(store.claim(board, 1, '', 'abc'), error(400))
  await assert.rejects(store.claim(board, 1, 'unknown', 'abc'), error(404))
  await assert.rejects(store.claim(board, 1, 'd0', 'abc'), error(409))
  assert.equal(counts.writes, 1)
})

// These are synthetic post-authorizer events. No real credentials or SDK client is used.
const clientId = 'localtestclient'
const claims = { sub: 'example-user', token_use: 'access', client_id: clientId }
const token = 'b'.repeat(64)
const event = (body: unknown, routeKey = 'POST /board') => ({
  version: '2.0',
  routeKey,
  body: JSON.stringify(body),
  requestContext: { http: { method: 'POST' }, authorizer: { jwt: { claims } } },
})
function configure(t: TestContext) {
  const old = process.env.CLIENT
  process.env.CLIENT = clientId
  t.after(() => {
    if (old === undefined) delete process.env.CLIENT
    else process.env.CLIENT = old
  })
}

test('both protected routes require an access token for this client before any storage call', async (t) => {
  configure(t)
  const noStore = (): never => assert.fail('must not access storage')
  for (const route of ['POST /plan', 'POST /board']) {
    const e = event(route === 'POST /plan' ? sample : { token, action: 'get' }, route)
    for (const identity of [
      undefined,
      { ...claims, sub: '' },
      { ...claims, token_use: 'id' },
      { ...claims, client_id: 'different' },
    ]) {
      const requestContext = {
        http: e.requestContext.http,
        authorizer: identity ? { jwt: { claims: identity } } : undefined,
      }
      assert.equal((await dispatch({ ...e, requestContext }, noStore)).statusCode, 401)
    }
  }
  const res = await dispatch(event(sample, 'POST /plan'), noStore)
  assert.equal(res.statusCode, 200)
  const payload = JSON.parse(res.body)
  assert.equal(payload.plan.delivered, 20)
  assert.equal(payload.baseline.delivered, 10)
  delete process.env.CLIENT
  assert.equal((await dispatch(event({ token, action: 'get' }), noStore)).statusCode, 401)
})

test('invalid board requests and unknown routes are rejected without reads or writes', async (t) => {
  configure(t)
  const { store, counts } = fixture()
  const e = event({ token, action: 'get' })
  for (const [request, status] of [
    [{ ...e, version: '1.0' }, 400],
    [{ ...e, routeKey: 'POST /other' }, 404],
    [{ ...e, body: '{' }, 400],
    [{ ...e, isBase64Encoded: true }, 400],
    [{ ...e, body: 'ø'.repeat(32769) }, 413],
    [event({ action: 'get' }), 400],
    [event({ action: 'get', token: token.slice(1) }), 400],
    [event({ action: 'get', token: 'z'.repeat(64) }), 400],
    [event({ action: 'replace', token }), 400],
    [event({ action: 'init', token, revision: 1, batch: sample }), 400],
  ] as const)
    assert.equal((await dispatch(request, () => store)).statusCode, status)
  assert.deepEqual(counts, { reads: 0, writes: 0, conflicts: 0 })
})

test('board dispatch hashes keys, isolates boards and recomputes the caller’s proposed shipment', async (t) => {
  configure(t)
  const { store, rows } = fixture()
  const post = (payload: object) => dispatch(event({ token, ...payload }), () => store)
  const init = {
    action: 'init',
    revision: 0,
    batch: {
      ...sample,
      claims: [{}],
      drivers: sample.drivers.map((d) => ({
        ...d,
        minutes: { ...d.minutes, extra: 2 },
        quantity: 90,
      })),
    },
  }
  const created = await post(init)
  assert.equal(created.statusCode, 201)
  assert.equal(created.headers['cache-control'], 'no-store')
  assert.deepEqual(JSON.parse(created.body), { batch: sample, revision: 1, claims: [] })
  assert.deepEqual([...rows.keys()], [createHash('sha256').update(token).digest('hex')])
  assert.ok(!JSON.stringify([...rows.values()]).includes(token))
  assert.equal((await post(init)).statusCode, 409)
  assert.equal(JSON.parse((await post({ action: 'get', token: 'a'.repeat(64) })).body), null)
  const claim = {
    action: 'claim',
    revision: 1,
    driver: 'd0',
    requestId: 'op1',
    quantity: 600,
    shelter: 's0',
  }
  const held = await post(claim)
  assert.equal(held.statusCode, 200)
  assert.deepEqual(JSON.parse(held.body).claims, [
    { driver: 'd0', shelter: 's1', quantity: 10, eta: 18, status: 'reserved' },
  ])
  assert.equal((await post(claim)).body, held.body)
  assert.equal((await post({ ...claim, driver: 'd1', requestId: 'op2' })).statusCode, 409)
  const freed = await post({ action: 'cancel', revision: 2, driver: 'd0', requestId: 'op3' })
  assert.deepEqual(JSON.parse(freed.body).claims, [])
  assert.equal((await post({ ...claim, revision: 3, requestId: 'op4' })).statusCode, 200)
  const done = await post({ action: 'deliver', revision: 4, driver: 'd0', requestId: 'op5' })
  assert.equal(JSON.parse(done.body).claims[0].status, 'delivered')
  assert.equal((await post({ action: 'get' })).body, done.body)
})

test('a disruption and a conflicting reservation cannot both commit the same revision', async () => {
  for (const incidentFirst of [false, true]) {
    const { store, counts } = fixture()
    await store.init(board, sample, 0)
    const cancelDriver = () =>
      store.disrupt(board, 1, { kind: 'cancelDriver', driver: 'd1' }, 'withdraw')
    const reserve = () => store.claim(board, 1, 'd1', 'hold')
    const racing = incidentFirst ? [cancelDriver(), reserve()] : [reserve(), cancelDriver()]
    const outcomes = await Promise.allSettled(racing)
    const failure = outcomes.find((result) => result.status === 'rejected')
    assert.ok(failure && error(409)(failure.reason))
    assert.equal(counts.conflicts, 1)
    assert.equal(counts.writes, 2)
    const saved = await store.get(board)
    assert.equal(saved?.revision, 2)
    assert.equal(saved.claims.length, saved.batch.drivers[1].available ? 1 : 0)
    assert.equal(remaining(saved).stock, saved.claims.length ? 10 : 20)
    if (saved.claims.length) {
      await assert.rejects(
        store.disrupt(board, 2, { kind: 'cancelDriver', driver: 'd1' }, 'retry'),
        error(409),
      )
    } else {
      await assert.rejects(store.claim(board, 2, 'd1', 'retry'), error(409))
    }
  }
})

test('disruption receipts deduplicate simultaneous and delayed retries by the complete payload', async () => {
  const { store, counts } = fixture()
  await store.init(board, sample, 0)
  const incident = { kind: 'closeEarly', shelter: 's1', minutes: 2 } as const
  const repeat = () => store.disrupt(board, 1, incident, 'adjust')
  const [first, second] = await Promise.all([repeat(), repeat()])
  assert.deepEqual(first, second)
  assert.equal(first.batch.shelters[1].closes, 18)
  assert.equal(counts.conflicts, 1)
  assert.equal(counts.writes, 2)
  await assert.rejects(store.disrupt(board, 1, { ...incident, minutes: 1 }, 'adjust'), error(409))
  await assert.rejects(
    store.disrupt(board, 1, { ...incident, shelter: 's0' }, 'adjust'),
    error(409),
  )
  await assert.rejects(store.disrupt(board, 1, { kind: 'delay', minutes: 2 }, 'adjust'), error(409))
  await assert.rejects(store.disrupt(board, 2, incident, 'adjust'), error(409))
  await assert.rejects(store.claim(board, 2, 'd0', 'adjust'), error(409))
  const held = await store.claim(board, 2, 'd0', 'hold')
  assert.deepEqual(
    await store.disrupt(board, 1, { minutes: 2, kind: 'closeEarly', shelter: 's1' }, 'adjust'),
    held,
  )
  assert.deepEqual(await store.claim(board, 2, 'd0', 'hold'), held)
  await assert.rejects(store.disrupt(board, 2, incident, 'hold'), error(409))
  assert.equal(counts.writes, 3)
})

test('changes respect the latest arrival, preserve the booked ETA and keep delivered stock locked', async () => {
  const { store, counts } = fixture()
  await store.init(board, sample, 0)
  const held = await store.claim(board, 1, 'd0', 'hold')
  const fog = { kind: 'delay', minutes: 1 } as const
  const close = { kind: 'closeEarly', minutes: 1, shelter: 's1' } as const
  const cancel = { kind: 'cancelDriver', driver: 'd0' } as const
  const delayed = await store.disrupt(board, 2, fog, 'fog')
  assert.deepEqual(await store.claim(board, 1, 'd0', 'hold'), delayed)
  const atClosing = await store.disrupt(board, 3, close, 'early')
  assert.equal(atClosing.batch.delay, 1)
  assert.equal(atClosing.batch.shelters[1].closes, 19)
  assert.deepEqual(atClosing.claims, held.claims)
  assert.equal(remaining(atClosing).stock, 10)
  for (const change of [fog, close, cancel])
    await assert.rejects(store.disrupt(board, 4, change, 'conflict'), error(409))
  assert.deepEqual(await store.get(board), atClosing)
  assert.equal(counts.writes, 4)
  const done = await store.deliver(board, 4, 'd0', 'done')
  assert.equal(held.claims[0].eta, 18)
  assert.equal(done.claims[0].eta, 19)
  const later = await store.disrupt(board, 5, fog, 'later')
  assert.equal(later.batch.delay, 2)
  assert.deepEqual(later.claims, done.claims)
  assert.equal(remaining(later).stock, 10)
  await assert.rejects(store.disrupt(board, 6, cancel, 'undo'), error(409))
  const second = await store.claim(board, 6, 'd1', 'hold2')
  assert.equal(second.claims[1].eta, 14)
  assert.equal(remaining(second).stock, 0)
  assert.equal(counts.writes, 7)
})

test('disruption API validates all changes and replans only against its stored inputs', async (t) => {
  configure(t)
  const { store, rows, counts } = fixture()
  const post = (payload: object) => dispatch(event({ token, ...payload }), () => store)
  await post({ action: 'init', revision: 0, batch: sample })
  const request = { action: 'disrupt', revision: 1, requestId: 'adjust' }
  for (const incident of [
    null,
    [],
    undefined,
    { kind: 'other' },
    { kind: 'delay', minutes: 0 },
    { kind: 'delay', minutes: 121 },
    { kind: 'delay', minutes: 1.5 },
    { kind: 'delay', minutes: '3' },
    { kind: 'delay', minutes: 2, extra: 'must-not-persist' },
    { kind: 'closeEarly', shelter: 's1', minutes: 21 },
    { kind: 'closeEarly', shelter: 'missing', minutes: 1 },
    { kind: 'cancelDriver', driver: 'unknown' },
  ])
    assert.equal((await post({ ...request, incident })).statusCode, 400)
  const incident = { kind: 'cancelDriver', driver: 'd1' }
  assert.equal((await post({ ...request, incident, revision: 0 })).statusCode, 400)
  assert.equal((await post({ ...request, incident, requestId: 'bad id' })).statusCode, 400)
  assert.equal(counts.writes, 1)
  const changed = await post({
    ...request,
    incident,
    claims: [{}],
    batch: { stock: 600, name: 'must-not-persist' },
  })
  assert.equal(changed.statusCode, 200)
  const updated = JSON.parse(changed.body)
  assert.equal(updated.revision, 2)
  assert.equal(updated.batch.stock, 20)
  assert.equal(updated.batch.drivers[1].available, false)
  assert.deepEqual(updated.claims, [])
  assert.ok(!JSON.stringify([...rows.values()]).includes('must-not-persist'))
  assert.equal((await post({ ...request, incident })).body, changed.body)
  const claim = { action: 'claim', driver: 'd0', requestId: 'hold' }
  assert.equal((await post({ ...claim, revision: 1 })).statusCode, 409)
  const reserved = await post({ ...claim, revision: 2, shelter: 's1' })
  assert.deepEqual(JSON.parse(reserved.body).claims, [
    { driver: 'd0', shelter: 's0', quantity: 10, eta: 8, status: 'reserved' },
  ])
  assert.equal(
    (
      await post({
        ...request,
        revision: 3,
        requestId: 'blocked',
        incident: { kind: 'delay', minutes: 13 },
      })
    ).statusCode,
    409,
  )
  assert.equal(counts.writes, 3)
})

test('Delhi demo keeps all 40 reserved blankets when fog would make Asha late', async () => {
  const { store, counts } = fixture()
  await store.init(board, scenarios[0], 0)
  const held = await store.claim(board, 1, 'd0', 'reserve-asha')
  assert.deepEqual(held.claims, [
    { driver: 'd0', shelter: 's0', quantity: 40, eta: 18, status: 'reserved' },
  ])
  assert.equal(remaining(held).stock, 80)
  await assert.rejects(
    store.disrupt(board, 2, { kind: 'delay', minutes: 8 }, 'unsafe-fog'),
    error(409),
  )
  assert.deepEqual(await store.get(board), held)
  assert.equal(counts.writes, 2)
})

test('Delhi cancellation lets two volunteers cover Karol Bagh and accounts for every blanket', async () => {
  const { store } = fixture()
  await store.init(board, scenarios[0], 0)
  let state = await store.disrupt(board, 1, { kind: 'cancelDriver', driver: 'd1' }, 'kabir')
  for (const driver of ['d3', 'd4', 'd0', 'd2', 'd5']) {
    state = await store.claim(board, state.revision, driver, 'reserve-' + driver)
  }
  assert.deepEqual(
    state.claims.map(({ driver, shelter, quantity }) => [driver, shelter, quantity]),
    [
      ['d3', 's2', 20],
      ['d4', 's2', 10],
      ['d0', 's0', 40],
      ['d2', 's1', 35],
      ['d5', 's3', 10],
    ],
  )
  const free = remaining(state)
  assert.equal(free.stock, 5)
  assert.deepEqual(
    free.shelters.map(({ name, need }) => [name, need]),
    [
      ['Daryaganj', 10],
      ['Civil Lines', 15],
    ],
  )
  for (const { driver } of state.claims) {
    state = await store.deliver(board, state.revision, driver, 'deliver-' + driver)
  }
  assert.ok(state.claims.every((c) => c.status === 'delivered'))
  assert.equal(
    state.claims.reduce((sum, trip) => sum + trip.quantity, 0),
    115,
  )
  assert.deepEqual(remaining(state), free)
  assert.deepEqual(await store.get(board), state)
})
