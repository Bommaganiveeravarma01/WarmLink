// Live integration check. Creates two temporary identities and two synthetic, expiring boards.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { scenarios } from '../src/scenarios.ts'
import { remaining } from '../src/cloud/remaining.ts'

const stack = process.env.WARMLINK_STACK || 'warmlink-winter'
function aws(service, operation, data) {
  // Keep temporary passwords out of process listings and logs.
  const dir = mkdtempSync(join(tmpdir(), 'warmlink-test-'))
  try {
    const file = join(dir, 'input.json')
    writeFileSync(file, JSON.stringify(data), { mode: 0o600 })
    const r = spawnSync(
      'aws',
      [
        service,
        operation,
        '--cli-input-json',
        'file://' + file,
        '--output',
        'json',
        '--no-cli-pager',
      ],
      { encoding: 'utf8', timeout: 45000 },
    )
    if (r.status !== 0)
      throw Error(
        operation +
          ' failed ' +
          (r.stderr?.match(/\([A-Za-z]+Exception\)/)?.[0] || 'Check AWS profile and permissions.'),
      )
    return JSON.parse(r.stdout || '{}')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const info = aws('cloudformation', 'describe-stacks', { StackName: stack }).Stacks[0]
assert.ok(info.Tags.some((x) => x.Key === 'Project' && x.Value === 'WarmLink'))
const { Url, Login, PoolId, AppClient } = Object.fromEntries(
  info.Outputs.map((x) => [x.OutputKey, x.OutputValue]),
)
assert.ok(/^https:\/\/[a-z0-9]+\.execute-api\.[a-z0-9-]+\.amazonaws\.com$/.test(Url))
const testUsers = []
function coordinator() {
  const Username = 'check-' + randomUUID() + '@example.invalid'
  const Password = 'W!7a' + randomBytes(30).toString('hex')
  const user = { UserPoolId: PoolId, Username }
  aws('cognito-idp', 'admin-create-user', {
    ...user,
    MessageAction: 'SUPPRESS',
    UserAttributes: [
      { Name: 'email', Value: Username },
      { Name: 'email_verified', Value: 'true' },
    ],
  })
  testUsers.push(user)
  aws('cognito-idp', 'admin-set-user-password', { ...user, Password, Permanent: true })
  const result = aws('cognito-idp', 'admin-initiate-auth', {
    UserPoolId: PoolId,
    ClientId: AppClient,
    AuthFlow: 'ADMIN_USER_PASSWORD_AUTH',
    AuthParameters: { USERNAME: Username, PASSWORD: Password },
  })
  assert.ok(result.AuthenticationResult?.AccessToken)
  return result.AuthenticationResult
}
async function post(path, data, access, expected = 200) {
  const headers = { 'content-type': 'application/json' }
  if (access) headers.authorization = 'Bearer ' + access
  const r = await fetch(Url + path, {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
  })
  if (expected)
    assert.equal(r.status, expected, path + ' ' + (data.action || 'plan') + ' returned ' + r.status)
  return { status: r.status, data: await r.json() }
}
async function run() {
  const page = await fetch(Url + '/', { signal: AbortSignal.timeout(20000) })
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.ok(
    html.includes('name="warmlink" data-client="' + AppClient + '" data-login="' + Login + '"'),
  )
  const nonce = html.match(/<script nonce="([^"]+)" type="module">/)?.[1]
  assert.ok(
    nonce &&
      page.headers.get('content-security-policy')?.includes("script-src 'nonce-" + nonce + "'"),
  )
  const batch = scenarios[1]
  await post('/board', {}, null, 401)
  await post('/plan', batch, null, 401)
  console.log('Public page, sign-in metadata, CSP nonce and both anonymous rejections passed.')
  const a = coordinator(),
    b = coordinator()
  await post('/plan', batch, a.IdToken, 401)
  const { plan, baseline } = (await post('/plan', batch, a.AccessToken)).data
  assert.deepEqual([plan.delivered, baseline.delivered], [20, 10])
  console.log(
    'Two distinct Cognito sign-ins passed. ID token rejected. Signed-in plan scored 20 vs 10.',
  )
  let token = randomBytes(32).toString('hex')
  const board = (action, params = {}, status = 200, who = a) =>
    post('/board', { token, action, ...params }, who.AccessToken, status)
  const init = { batch, revision: 0 }
  assert.equal((await board('init', init, 201)).data.revision, 1)
  await board('init', init, 409)
  assert.equal((await board('get', {}, 200, b)).data.revision, 1)
  assert.equal((await board('get', { token: randomBytes(32).toString('hex') }, 200, b)).data, null)
  const claim = () => ({
    driver: 'd0',
    requestId: randomUUID(),
    quantity: 600,
    shelter: 's0',
    revision: 1,
  })
  const attempts = [claim(), claim()]
  const race = await Promise.all([a, b].map((user, i) => board('claim', attempts[i], 0, user)))
  assert.deepEqual(race.map((x) => x.status).sort(), [200, 409])
  const winner = race.findIndex((x) => x.status === 200)
  const saved = (await board('claim', attempts[winner], 200, [a, b][winner])).data
  assert.equal(saved.revision, 2)
  assert.equal(saved.claims.length, 1)
  assert.deepEqual(saved.claims[0], {
    ...plan.trips.find((t) => t.driver === 'd0'),
    status: 'reserved',
  })
  assert.equal(remaining(saved).stock, 10)
  console.log(
    'Concurrent claims returned 200 and 409. Server computed the trip and replay held stock only once.',
  )
  const change = (action, revision, who, status = 200) =>
    board(action, { driver: 'd0', revision, requestId: randomUUID() }, status, who)
  assert.equal(remaining((await change('cancel', 2, b)).data).stock, 20)
  assert.equal((await change('claim', 3, a)).data.revision, 4)
  assert.equal((await change('deliver', 4, b)).data.revision, 5)
  await change('cancel', 5, a, 409)
  const final = (await board('get')).data
  assert.equal(final.revision, 5)
  assert.equal(final.claims[0].status, 'delivered')
  assert.equal(remaining(final).stock, 10)
  console.log(
    'Release, re-reservation, delivery, delivery lock and final inventory passed across both accounts.',
  )
  // Refill the demo API's five-request-per-second allowance before the second burst.
  await wait(2500)
  const fog = { revision: 5, requestId: randomUUID(), incident: { kind: 'delay', minutes: 3 } }
  const [first, retry] = await Promise.all([a, b].map((who) => board('disrupt', fog, 200, who)))
  assert.deepEqual(first.data, retry.data)
  assert.equal(first.data.revision, 6)
  assert.equal(first.data.batch.delay, 3)
  assert.deepEqual(first.data.claims, final.claims)
  await board('disrupt', { ...fog, incident: { kind: 'delay', minutes: 2 } }, 409)
  const disrupt = (revision, incident, status = 200) =>
    board('disrupt', { revision, incident, requestId: randomUUID() }, status, b)
  const early = await disrupt(6, { kind: 'closeEarly', shelter: 's0', minutes: 5 })
  assert.equal(early.data.batch.shelters[0].closes, 15)
  const second = { driver: 'd1', requestId: randomUUID() }
  await board('claim', { ...second, revision: 6 }, 409)
  const held = (await board('claim', { ...second, revision: 7 })).data
  assert.equal(held.claims[1].eta, 15)
  assert.equal(remaining(held).stock, 0)
  const withdraw = { kind: 'cancelDriver', driver: 'd1' }
  await disrupt(8, { kind: 'delay', minutes: 1 }, 409)
  await disrupt(8, withdraw, 409)
  await board('cancel', { driver: 'd1', revision: 8, requestId: randomUUID() })
  await disrupt(9, withdraw)
  const updated = (await board('get')).data
  assert.equal(updated.revision, 10)
  assert.equal(updated.batch.drivers[1].available, false)
  assert.deepEqual(updated.claims, final.claims)
  assert.equal(remaining(updated).stock, 10)
  console.log(
    'Disruption retries, stale revisions, updated arrival times, reservation protection and volunteer withdrawal passed.',
  )
  // Independent board to verify the estimate confirmed at delivery survives later weather.
  await wait(2500)
  token = randomBytes(32).toString('hex')
  await board('init', init, 201)
  const booked = (await change('claim', 1, a)).data
  assert.equal(booked.claims[0].eta, 18)
  await disrupt(2, { kind: 'delay', minutes: 2 })
  const completed = (await change('deliver', 3, b)).data
  assert.equal(completed.claims[0].eta, 20)
  await disrupt(4, { kind: 'delay', minutes: 3 })
  const later = (await board('get')).data
  assert.deepEqual(later.claims, completed.claims)
  assert.equal(remaining(later).stock, 10)
  console.log(
    'Travel estimate held at 20 minutes after delivery, even after a further fog increase.',
  )
}
try {
  await run()
} finally {
  let cleaned = 0
  for (const user of testUsers) {
    try {
      aws('cognito-idp', 'admin-delete-user', user)
      cleaned++
    } catch {
      console.error('Remove the remaining synthetic account from the test pool', user.Username)
    }
  }
  console.log('Removed ' + cleaned + ' of ' + testUsers.length + ' temporary Cognito accounts.')
  assert.equal(cleaned, testUsers.length)
}
