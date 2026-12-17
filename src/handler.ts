import { allocate, nearestFirst } from './engine/allocate.ts'
import { validate } from './engine/model.ts'
import type { Batch } from './engine/model.ts'

interface Event {
  version?: string
  requestContext?: { http?: { method?: string } }
  body?: string
  isBase64Encoded?: boolean
}

function response(statusCode: number, data: object) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    body: JSON.stringify(data),
  }
}

/** Stateless POST /plan Lambda proxy adapter. Require authentication at the gateway before deployment. */
export async function handler(event: Event) {
  if (event?.version !== '2.0') return response(400, { error: 'Expected an HTTP API v2 event.' })
  if (event.requestContext?.http?.method !== 'POST')
    return response(405, { error: 'POST required.' })
  if (typeof event.body !== 'string')
    return response(400, { error: 'Expected a JSON request body.' })
  if (Buffer.byteLength(event.body) > 65536) return response(413, { error: 'Request too large.' })
  let batch: Batch
  try {
    if (event.isBase64Encoded !== undefined && typeof event.isBase64Encoded !== 'boolean')
      return response(400, { error: 'Encoding flag must be a boolean.' })
    let text = event.body
    if (event.isBase64Encoded) {
      const bytes = Buffer.from(text, 'base64')
      // Buffer.from silently discards damaged characters and excess padding.
      if (bytes.toString('base64') !== text) return response(400, { error: 'Invalid Base64 body.' })
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    }
    batch = JSON.parse(text)
    validate(batch)
  } catch {
    return response(400, { error: 'Malformed JSON or invalid dispatch inputs.' })
  }
  return response(200, { plan: allocate(batch), baseline: nearestFirst(batch) })
}
