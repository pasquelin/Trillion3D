// The placements of a model joined by the cells of a widening grid (`placementZones.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlacementZones, ZONE_LINES, ZONE_PIVOT } from './placementZones.ts'

/** Zones of placements that stand unturned at an `x`. */
function row(capacity: number) {
  const zones = createPlacementZones(capacity)
  const at = (x: number) =>
    zones.enter([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1], [0, 0, 0], 1, 0, 1)
  const spans = () =>
    Array.from({ length: zones.count() }, (_, k) => {
      const o = k * ZONE_LINES + ZONE_PIVOT
      return [zones.low[o], zones.high[o]]
    })
  return { at, spans }
}

test('a placement past the grid widens it, and one that stands nowhere finite ends the search', () => {
  const { at, spans } = row(8)
  for (const x of [0, 1e6, 1e6 + 1, Infinity]) at(x)
  assert.deepEqual(spans().slice(0, 2), [
    [0, 0],
    [1e6, 1e6 + 1],
  ])
  assert.equal(spans().length, 3, 'the one that is not finite apart')
})

test('zones made to fit never join far places', () => {
  const { at, spans } = row(16)
  for (let k = 0; k < 4000; k++) at((k % 2 ? -1 : 1) * 200_000 + (k >> 1))
  assert.ok(spans().length <= 16)
  for (const [from, to] of spans()) assert.ok(to - from < 2000, `a zone of ${to - from} m`)
})
