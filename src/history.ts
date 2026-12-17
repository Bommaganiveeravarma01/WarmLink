import { validate } from './engine/model.ts'
import { scenarios } from './scenarios.ts'
import type { Scenario } from './scenarios.ts'

export interface Run {
  batch: Scenario
  at: number
}
export const historyKey = 'warmlink.v1'
export const historyLimit = 12

// An interrupted write or an old, incompatible record should not hide its neighbors.
export function readHistory(raw: string | null): Run[] {
  if (!raw) return []
  let entries: unknown
  try {
    entries = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(entries)) return []
  const valid: Run[] = []
  for (const entry of entries) {
    try {
      const { batch, at } = entry as Run
      validate(batch)
      if (
        !batch.shelters.length ||
        !batch.drivers.length ||
        !Number.isFinite(at) ||
        !Number.isFinite(new Date(at).valueOf()) ||
        !scenarios.some((s) => s.name === batch.name && s.hub === batch.hub)
      )
        continue
      valid.push({ batch, at })
      if (valid.length === historyLimit) break
    } catch {
      continue
    }
  }
  return valid
}

export function loadHistory(
  fallback: Run[] = [],
  read: () => string | null = () => localStorage.getItem(historyKey),
) {
  try {
    return readHistory(read())
  } catch {
    return fallback
  }
}
