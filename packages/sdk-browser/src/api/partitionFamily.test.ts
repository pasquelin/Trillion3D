// A world's partition comes with its family, fetched by the first ask (`world.partition()`): the
// same handle at every ask of one world, another world's its own, each filling its world's feed.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WorldParts } from '../session/world/worldParts.ts'
import { families } from '../session/host/families.ts'
import { worldPartition } from './partitionFamily.ts'

const partsOf = () =>
  ({
    partition: { revision: 0 },
    invalidate() {},
    runtime: { explorer: null, models: [] },
    modules: { page: { state: () => ({ enabled: true, by: 'default', parts: {} }) } },
  }) as unknown as WorldParts

test("a world's partition: its family fetched once, the same handle at every ask, its feed filled", async () => {
  const parts = partsOf()
  const first = await worldPartition(parts)
  assert.ok(families.partition.arrived, 'the family arrived with the first ask')
  assert.equal(await worldPartition(parts), first)
  assert.equal(parts.partition.sources, first.sources, "the world's sessions read its sources")
  const other = partsOf()
  assert.notEqual(await worldPartition(other), first, "another world's is its own")
})
