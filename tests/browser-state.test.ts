import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createHash } from 'node:crypto'
import {
  activeBoard,
  savedBoards,
  saveSelection,
  boardLabel,
  updateMessage,
} from '../src/cloud/boards.ts'
import { scenarios } from '../src/scenarios.ts'

function stub(t: TestContext, key: string, value: unknown) {
  const initial = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { value, configurable: true })
  t.after(() => {
    if (initial) Object.defineProperty(globalThis, key, initial)
    else Reflect.deleteProperty(globalThis, key)
  })
}
function storage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
  }
}

test('same-named boards keep distinct labels and per-tab selections, missing boards leave the recent list', async (t) => {
  const tab = storage()
  stub(t, 'localStorage', storage())
  stub(t, 'sessionStorage', tab)
  const key = 'team',
    a = { token: 'a'.repeat(64), title: 'Delhi', opened: 1 },
    b = { ...a, token: 'b'.repeat(64), opened: 2 }
  saveSelection(key, a, a.token, [])
  saveSelection(key, b, b.token, [])
  assert.deepEqual(savedBoards(key), [b, a])
  assert.equal(activeBoard(key, savedBoards(key)), b.token)
  tab.setItem(key, a.token)
  assert.equal(activeBoard(key, savedBoards(key)), a.token)
  assert.equal(activeBoard('other', savedBoards('other')), undefined)
  assert.notEqual(await boardLabel(a.token), await boardLabel(b.token))
  assert.match(await boardLabel(a.token), /^[0-9A-F]{8}$/)
  saveSelection(key, undefined, b.token, [b, a])
  assert.equal(tab.getItem(key), a.token)
  saveSelection(key, undefined, a.token, [a])
  assert.equal(tab.getItem(key), null)
  assert.deepEqual(savedBoards(key), [])
})

test('an old successful request cannot claim a trip is still reserved after later writes', () => {
  assert.equal(updateMessage(1, 2, 'Reserved'), 'Reserved')
  assert.doesNotMatch(updateMessage(1, 3, 'Reserved'), /Reserved/)
  assert.match(updateMessage(1, 3, 'Reserved'), /changed since/)
})

test('the browser preserves its selected plan through PKCE, exchanges once and clears a rejected session', async (t) => {
  const base = 'https://demo.example.invalid'
  const login = 'https://test.auth.ap-southeast-2.amazoncognito.com'
  const tab = storage(),
    events = new EventTarget()
  let query = new URLSearchParams(),
    exchanges = 0,
    ended = 0
  const loc = {
    origin: base,
    search: '',
    hash: '',
    assign: (link: string) => {
      query = new URL(link).searchParams
    },
  }
  stub(t, 'document', { querySelector: () => ({ dataset: { client: 'test', login } }) })
  stub(t, 'location', loc)
  stub(t, 'window', events)
  stub(t, 'sessionStorage', tab)
  stub(t, 'history', { replaceState: () => {} })
  const clientPath = '../src/cloud/client.ts'
  const first = await import(clientPath + '?start')
  await first.signIn(scenarios[1])
  loc.search = '?code=example&state=' + query.get('state')
  stub(t, 'fetch', async (url: string, options: { body: URLSearchParams }) => {
    if (url === '/board') return new Response('{}', { status: 401 })
    exchanges++
    assert.equal(url, login + '/oauth2/token')
    assert.equal(query.get('code_challenge_method'), 'S256')
    assert.equal(
      query.get('code_challenge'),
      createHash('sha256').update(options.body.get('code_verifier')!).digest('base64url'),
    )
    const payload = Buffer.from(
      JSON.stringify({ sub: 'demo', exp: Date.now() / 1000 + 300 }),
    ).toString('base64url')
    return Response.json({ access_token: 'test.' + payload + '.sample' })
  })
  const cb = await import(clientPath + '?return')
  assert.deepEqual(cb.returningBatch(), scenarios[1])
  await Promise.all([cb.completeSignIn(), cb.completeSignIn()])
  assert.equal(exchanges, 1)
  const s = cb.identity()
  assert.equal(s.sub, 'demo')
  events.addEventListener(cb.sessionEnded, () => ended++)
  await assert.rejects(cb.request('key', 'get'), { statusCode: 401 })
  assert.equal(cb.identity(), undefined)
  assert.equal(ended, 1)
})

test('a 401 from a previous browser session never clears a newer sign-in', async (t) => {
  const tab = storage()
  stub(t, 'sessionStorage', tab)
  stub(t, 'window', new EventTarget())
  stub(t, 'document', {
    querySelector: () => ({ dataset: { client: 'test', login: 'https://login.example.invalid' } }),
  })
  stub(t, 'location', { origin: 'https://demo.example.invalid', search: '', hash: '' })
  const session = (access: string) =>
    tab.setItem(
      'warmlink.auth.session',
      JSON.stringify({ sub: 'demo', access, expires: Date.now() + 300000 }),
    )
  session('earlier')
  stub(t, 'fetch', async () => {
    session('newer')
    return new Response('{}', { status: 401 })
  })
  const client = await import('../src/cloud/client.ts')
  await assert.rejects(client.request('key', 'get'), { statusCode: 401 })
  assert.equal(client.identity()?.access, 'newer')
})
