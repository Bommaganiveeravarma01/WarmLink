import type { State } from './remaining.ts'
import type { Incident } from '../engine/incident.ts'
import { readHistory } from '../history.ts'
import type { Scenario } from '../scenarios.ts'

const config = document.querySelector<HTMLMetaElement>('meta[name="warmlink"]')?.dataset
const domain = config?.login || ''
const client = config?.client || ''
export const cloudEnabled = !!(client && domain)
const redirect = location.origin + '/'
const params = new URLSearchParams(location.search)
export const returning =
  cloudEnabled && (params.has('code') || params.has('error') || location.hash === '#cloud')
const key = 'warmlink.auth.'
function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}
function random() {
  return encode(crypto.getRandomValues(new Uint8Array(32)))
}
// Restore the plan that was actually open, even if another tab has run a plan since.
export function returningBatch() {
  if (!params.has('code') && !params.has('error')) return
  try {
    const flow = JSON.parse(sessionStorage.getItem(key + 'flow') || 'null')
    if (flow?.state && flow.state === params.get('state'))
      return readHistory(JSON.stringify([{ batch: flow.batch, at: Date.now() }]))[0]?.batch
  } catch {
    return
  }
}
export async function signIn(batch: Scenario) {
  const verifier = random(),
    state = random()
  const challenge = encode(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  )
  sessionStorage.setItem(key + 'flow', JSON.stringify({ verifier, state, batch }))
  const query = new URLSearchParams({
    client_id: client,
    response_type: 'code',
    scope: 'openid email',
    redirect_uri: redirect,
    state,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  })
  location.assign(domain + '/oauth2/authorize?' + query)
}
export function signOut() {
  sessionStorage.removeItem(key + 'session')
  location.replace(
    domain + '/logout?' + new URLSearchParams({ client_id: client, logout_uri: redirect }),
  )
}
export function identity(): { sub: string; access: string; expires: number } | undefined {
  try {
    const s = JSON.parse(sessionStorage.getItem(key + 'session') || 'null')
    if (s?.sub && s.access && s.expires > Date.now()) return s
  } catch {
    return
  }
}
let auth: Promise<void> | undefined
export function completeSignIn() {
  if (!params.has('code') && !params.has('error')) return Promise.resolve()
  return (auth ??= (async () => {
    history.replaceState(null, '', '/#cloud')
    const flow = JSON.parse(sessionStorage.getItem(key + 'flow') || 'null')
    sessionStorage.removeItem(key + 'flow')
    if (!flow?.state || flow.state !== params.get('state') || !params.get('code'))
      throw Error('Sign in was interrupted.')
    const result = await fetch(domain + '/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: client,
        redirect_uri: redirect,
        code_verifier: flow.verifier,
        code: params.get('code')!,
      }),
      signal: AbortSignal.timeout(18000),
    })
    if (!result.ok) throw Error('Please sign in again.')
    const data = await result.json()
    const { sub, exp } = JSON.parse(
      atob(data.access_token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')),
    )
    sessionStorage.setItem(
      key + 'session',
      JSON.stringify({ sub, access: data.access_token, expires: exp * 1000 }),
    )
  })())
}
export const sessionEnded = 'warmlink-session-ended'
function expireSession(access?: string) {
  // Ignore a delayed 401 from a previous session if the user has signed back in.
  const current = identity()
  if (current && current.access !== access) return
  try {
    sessionStorage.removeItem(key + 'session')
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(sessionEnded))
}
export class CloudError extends Error {
  statusCode: number
  constructor(status: number) {
    super('Cloud request failed')
    this.statusCode = status
  }
}
export async function request(
  token: string,
  action: 'get' | 'init' | 'claim' | 'cancel' | 'deliver' | 'disrupt',
  options?: {
    batch?: Scenario
    revision?: number
    driver?: string
    requestId?: string
    incident?: Incident
  },
): Promise<State | null> {
  const s = identity()
  if (!cloudEnabled) throw new CloudError(401)
  if (!s) {
    expireSession()
    throw new CloudError(401)
  }
  const r = await fetch('/board', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.access },
    body: JSON.stringify({ token, action, ...options }),
    signal: AbortSignal.timeout(12000),
  })
  if (r.status === 401) expireSession(s.access)
  if (!r.ok) throw new CloudError(r.status)
  return r.json()
}
