import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { Store, StoreError } from './store.ts'
import { handler as plan } from '../handler.ts'

interface Event {
  version: string
  routeKey: string
  body?: string
  isBase64Encoded?: boolean
  requestContext: {
    http: { method: string }
    authorizer?: { jwt?: { claims?: Record<string, string> } }
  }
}
const header = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000',
}
function json(statusCode: number, data: unknown) {
  return {
    statusCode,
    headers: { ...header, 'content-type': 'application/json' },
    body: JSON.stringify(data),
  }
}
let html: string | undefined
function page() {
  const client = process.env.CLIENT!,
    login = process.env.LOGIN!
  if (
    !/^[a-zA-Z0-9]+$/.test(client) ||
    !/^https:\/\/[a-z0-9-]+\.auth\.[a-z0-9-]+\.amazoncognito\.com$/.test(login)
  )
    throw new Error('Missing configuration')
  html ??= readFileSync(
    join(process.env.LAMBDA_TASK_ROOT || 'build/cloud', 'WarmLink.html'),
    'utf8',
  )
  const nonce = randomBytes(18).toString('base64')
  const body = html
    .replace(
      '<head>',
      '<head><meta name="warmlink" data-client="' + client + '" data-login="' + login + '">',
    )
    .replace('<script type="module">', '<script nonce="' + nonce + '" type="module">')
  return {
    statusCode: 200,
    headers: {
      ...header,
      'content-type': 'text/html; charset=utf-8',
      'x-frame-options': 'DENY',
      'content-security-policy':
        "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'nonce-" +
        nonce +
        "'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'self' " +
        login +
        "; form-action 'self'",
    },
    body,
  }
}

let store: Store | undefined
function storage() {
  return (store ??= new Store(
    DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 2 })),
    process.env.TABLE!,
  ))
}
export async function dispatch(event: Event, getStore = storage) {
  if (event.version !== '2.0') return json(400, { error: 'Unsupported event' })
  if (event.routeKey === 'GET /' && event.requestContext.http.method === 'GET') return page()
  if (
    event.requestContext.http.method !== 'POST' ||
    !['POST /board', 'POST /plan'].includes(event.routeKey)
  )
    return json(404, { error: 'Unknown route' })
  // API Gateway verifies JWT signature, issuer, audience and expiry before invoking this function.
  const claims = event.requestContext.authorizer?.jwt?.claims
  if (
    !claims?.sub ||
    claims.token_use !== 'access' ||
    claims.client_id !== process.env.CLIENT ||
    !process.env.CLIENT
  )
    return json(401, { error: 'Sign in with a WarmLink access token.' })
  if (event.routeKey === 'POST /plan') return plan(event)
  if (!event.body || typeof event.body !== 'string' || event.isBase64Encoded)
    return json(400, { error: 'JSON required.' })
  if (Buffer.byteLength(event.body) > 65536) return json(413, { error: 'Request too large.' })
  let payload
  try {
    payload = JSON.parse(event.body)
  } catch {
    return json(400, { error: 'Malformed request.' })
  }
  if (typeof payload?.token !== 'string' || !/^[a-f0-9]{64}$/.test(payload.token))
    return json(400, { error: 'Invalid board key.' })
  const pk = createHash('sha256').update(payload.token).digest('hex')
  const { action, revision, driver, requestId, batch, incident } = payload
  try {
    const db = getStore()
    if (action === 'get') return json(200, await db.get(pk))
    if (action === 'init' && revision === 0) return json(201, await db.init(pk, batch, 0))
    if (action === 'disrupt') return json(200, await db.disrupt(pk, revision, incident, requestId))
    if (action === 'claim' || action === 'deliver' || action === 'cancel')
      return json(
        200,
        await db[action as 'claim' | 'cancel' | 'deliver'](pk, revision, driver, requestId),
      )
    return json(400, { error: 'Unknown operation.' })
  } catch (err) {
    if (err instanceof StoreError) return json(err.statusCode, { error: err.message })
    throw err
  }
}
export async function handler(event: Event) {
  try {
    return await dispatch(event)
  } catch (error) {
    console.error('WarmLink operation failed', error instanceof Error ? error.name : 'Unknown')
    return json(500, { error: 'Service temporarily unavailable.' })
  }
}
