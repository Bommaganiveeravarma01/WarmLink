import { isDeepStrictEqual } from 'node:util'
import { GetCommand, PutCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { allocate } from '../engine/allocate.ts'
import { applyIncident, conflict, type Incident } from '../engine/incident.ts'
import { validate } from '../engine/model.ts'
import type { Scenario } from '../scenarios.ts'
import { remaining, type State } from './remaining.ts'

export type { State } from './remaining.ts'

export class StoreError extends Error {
  readonly statusCode: number
  constructor(statusCode: number, message: string) {
    super(message)
    this.name = 'StoreError'
    this.statusCode = statusCode
  }
}

// The trip variant matches existing board receipts, including the flat driver field.
type Receipt = {
  revision: number
  requestId: string
} & (
  | { action: 'claim' | 'cancel' | 'deliver'; driver: string }
  | { action: 'disrupt'; incident: Incident }
)
interface Snapshot {
  state: State
  receipts: Receipt[]
}

const retention = 14 * 86400
const epoch = () => Math.floor(Date.now() / 1000)
const stale = () => new StoreError(409, 'Plan changed. Refresh the workspace and try again.')
const expired = () => new StoreError(404, 'Workspace not found or expired.')

function checkRevision(revision: number, min: number) {
  if (!Number.isSafeInteger(revision) || revision < min || revision >= Number.MAX_SAFE_INTEGER)
    throw new StoreError(400, 'Invalid revision.')
}

// Whitelist the fields persisted in a workspace. Ignore extraneous fields
// including client-provided trip quantities, claims and unknown travel keys.
function sanitize(batch: Scenario): Scenario {
  try {
    validate(batch)
    for (const label of [batch.name, batch.hub]) {
      if (
        typeof label !== 'string' ||
        label.length > 80 ||
        !label.trim() ||
        /[\u0000-\u001f]/.test(label)
      )
        throw Error()
    }
  } catch {
    throw new StoreError(400, 'Invalid dispatch batch.')
  }
  const shelters = batch.shelters.map(({ id, name, priority, need, closes }) => ({
    id,
    name,
    priority,
    need,
    closes,
  }))
  const drivers = batch.drivers.map(({ id, name, capacity, available, minutes }) => ({
    id,
    name,
    capacity,
    available,
    minutes: Object.fromEntries(shelters.map((s) => [s.id, minutes[s.id]])),
  }))
  return {
    name: batch.name,
    hub: batch.hub,
    stock: batch.stock,
    delay: batch.delay,
    shelters,
    drivers,
  }
}

function replay(snapshot: Snapshot, request: Receipt) {
  const found = snapshot.receipts.find((r) => r.requestId === request.requestId)
  if (!found) return false
  // Compare every payload field while ignoring the order of DynamoDB map entries.
  if (!isDeepStrictEqual(found, request))
    throw new StoreError(409, 'Request ID already used for a different operation.')
  return true
}

// Every change to a board and its request receipt shares one conditional write.
function transition({ batch, claims, revision }: State, request: Receipt): State {
  if (request.action === 'disrupt') {
    let updated: Scenario
    try {
      updated = applyIncident(batch, request.incident)
    } catch {
      throw new StoreError(400, 'Invalid disruption for this board.')
    }
    const reason = conflict(updated, claims)
    if (reason) throw new StoreError(409, reason)
    // Preserve all booked quantities and ETAs. New reservations use the updated
    // inputs, after subtracting these same claims from the original supply.
    return { batch: updated, revision: revision + 1, claims }
  }
  const { action, driver } = request
  if (!batch.drivers.some((d) => d.id === driver)) throw new StoreError(404, 'Unknown volunteer.')
  const next = { batch, revision: revision + 1, claims: claims.slice() }
  const i = claims.findIndex((t) => t.driver === driver)
  if (action === 'claim') {
    if (i !== -1) throw new StoreError(409, 'Volunteer already has a trip.')
    const trip = allocate(remaining({ batch, claims, revision })).trips.find(
      (t) => t.driver === driver,
    )
    if (!trip) throw new StoreError(409, 'No available trip for this volunteer.')
    next.claims.push({ ...trip, status: 'reserved' })
  } else {
    if (i === -1 || claims[i].status !== 'reserved')
      throw new StoreError(409, 'Only a reserved trip can be cancelled or delivered.')
    if (action === 'cancel') next.claims.splice(i, 1)
    else {
      // Freeze the estimate the coordinator confirmed, including any fog
      // added since reservation. Later weather must not change this record.
      const held = claims[i]
      const volunteer = batch.drivers.find((d) => d.id === driver)!
      next.claims[i] = {
        ...held,
        eta: volunteer.minutes[held.shelter] + batch.delay,
        status: 'delivered',
      }
    }
  }
  return next
}

export class Store {
  private readonly client: DynamoDBDocumentClient
  private readonly table: string
  constructor(client: DynamoDBDocumentClient, table: string) {
    this.client = client
    this.table = table
  }

  private async read(pk: string): Promise<Snapshot | null> {
    const { Item } = await this.client.send(
      new GetCommand({ TableName: this.table, Key: { pk }, ConsistentRead: true }),
    )
    // DynamoDB TTL deletion is asynchronous. Expired rows are already invisible.
    if (!Item || Item.expiresAt <= epoch()) return null
    return {
      state: { batch: JSON.parse(Item.batch), revision: Item.revision, claims: Item.claims },
      receipts: Item.receipts,
    }
  }

  private async write(pk: string, { state, receipts }: Snapshot): Promise<boolean> {
    const now = epoch()
    const create = state.revision === 1
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.table,
          // Encode the bounded input matrix as JSON so valid shelter IDs such as
          // "constructor" are never interpreted by the SDK as object properties.
          Item: {
            pk,
            revision: state.revision,
            batch: JSON.stringify(state.batch),
            claims: state.claims,
            receipts,
            expiresAt: now + retention,
          },
          ConditionExpression: create
            ? 'attribute_not_exists(#pk) OR #ttl <= :now'
            : '#rev = :expected AND #ttl > :now',
          ExpressionAttributeNames: create
            ? { '#pk': 'pk', '#ttl': 'expiresAt' }
            : { '#rev': 'revision', '#ttl': 'expiresAt' },
          ExpressionAttributeValues: create
            ? { ':now': now }
            : { ':now': now, ':expected': state.revision - 1 },
        }),
      )
      return true
    } catch (error) {
      if (error instanceof Error && error.name === 'ConditionalCheckFailedException') return false
      throw error
    }
  }

  async get(workspace: string): Promise<State | null> {
    return (await this.read(workspace))?.state ?? null
  }

  async init(workspace: string, batch: Scenario, revision: number): Promise<State> {
    checkRevision(revision, 0)
    const state: State = { batch: sanitize(batch), revision: revision + 1, claims: [] }
    if (revision > 0) {
      const current = await this.get(workspace)
      if (!current) throw expired()
      if (current.revision !== revision) throw stale()
      if (current.claims.some((t) => t.status === 'reserved'))
        throw new StoreError(409, 'Resolve active reservations before replacing this plan.')
    }
    if (!(await this.write(workspace, { state, receipts: [] }))) throw stale()
    return state
  }

  private async change(workspace: string, request: Receipt): Promise<State> {
    const { revision, requestId } = request
    checkRevision(revision, 1)
    if (
      typeof requestId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(requestId) ||
      (request.action !== 'disrupt' &&
        (typeof request.driver !== 'string' || !/^[a-zA-Z0-9-]{1,40}$/.test(request.driver)))
    )
      throw new StoreError(400, 'Invalid volunteer or request ID.')
    const current = await this.read(workspace)
    if (!current) throw expired()
    if (replay(current, request)) return current.state
    if (current.state.revision !== revision) throw stale()

    const state = transition(current.state, request)
    // Older retries outside the retained window are fenced by the revision.
    const receipts = [...current.receipts, request].slice(-64)
    if (await this.write(workspace, { state, receipts })) return state

    // Concurrent duplicate submissions may race after the same snapshot.
    const latest = await this.read(workspace)
    if (latest && replay(latest, request)) return latest.state
    throw stale()
  }

  claim(workspace: string, revision: number, driver: string, requestId: string) {
    return this.change(workspace, { action: 'claim', driver, revision, requestId })
  }
  cancel(workspace: string, revision: number, driver: string, requestId: string) {
    return this.change(workspace, { action: 'cancel', driver, revision, requestId })
  }
  deliver(workspace: string, revision: number, driver: string, requestId: string) {
    return this.change(workspace, { action: 'deliver', driver, revision, requestId })
  }
  disrupt(workspace: string, revision: number, incident: Incident, requestId: string) {
    return this.change(workspace, { action: 'disrupt', incident, revision, requestId })
  }
}
