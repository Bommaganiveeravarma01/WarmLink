import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readHistory, loadHistory } from '../src/history.ts'
import { mapSlots, scenarios } from '../src/scenarios.ts'
test('corrupt snapshots are skipped individually and only the 12 most recent valid runs survive', () => {
  const ok = Array.from({ length: 13 }, (_, i) => ({ batch: scenarios[i % 3], at: 1000 - i }))
  const items = [
    null,
    ok[0],
    { batch: { stock: -1 }, at: 0 },
    { batch: scenarios[0], at: 1e19 },
    ...ok.slice(1),
  ]
  assert.deepEqual(readHistory(JSON.stringify(items)), ok.slice(0, 12))
  for (const bad of [null, '', '[]', '{}', '{', 'null']) assert.deepEqual(readHistory(bad), [])
  assert.deepEqual(
    loadHistory(ok, () => {
      throw Error('No storage')
    }),
    ok,
  )
  assert.deepEqual(
    loadHistory(ok, () => null),
    [],
  )
})
test('removing and re-adding a site preserves other map positions', () => {
  const sites = scenarios[0].shelters
  assert.deepEqual(mapSlots(sites), [0, 1, 2, 3, 4])
  assert.deepEqual(mapSlots([...sites.slice(1), sites[0]]), [1, 2, 3, 4, 0])
  assert.deepEqual(mapSlots([{ ...sites[0], id: 'custom' }, sites[0], sites[2]]), [1, 0, 2])
})
