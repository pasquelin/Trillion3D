// A whole read of the roots that finds them as they stood — another epoch, the same roots —
// allocates nothing, whatever they place: a mesh's tiles, a field built at run time, an HLOD
// cell's stand-in. What they want is listed and found by numbers, in arrays the tracker keeps and
// writes over (`placedIndex.ts`): no key is spelled and no table made, for a root or a placement.
// Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { createObjectTracker, type TrackedRoot } from './objectTracker.ts'
import { atlas, field, rootAt } from './objectTracker.fixture.ts'

test('a whole read of the roots as they stood allocates nothing, whatever they place', () => {
  const tiles = [field, { ...field, tile: 1 }] as MeshField[]
  const cell = { ...field, mesh: 9, hlodCell: true } as MeshField
  const built = { ...field, mesh: -1 } as MeshField
  const roots: TrackedRoot[] = Array.from({ length: 64 }, (_, k) => {
    const root = rootAt(k * 10)
    if (k % 4 === 1) return { ...root, runtime: true }
    if (k % 4 === 2) return { ...root, field: cell, instance: k & 4, standsFor: 0 }
    return root
  })
  const tracker = createObjectTracker(new Map([[0, tiles]]), atlas, () => built)
  const moving = () => false
  tracker.sync(roots, moving, 0, 1e9)
  const placed = tracker.objects.length
  let epoch = 0
  const bytes = grown(() => tracker.sync(roots, moving, ++epoch, 1e9), [tracker.sync])
  assert.equal(placed, 96, 'two tiles of each compiled root, a field of each other')
  assert.equal(tracker.objects.length, placed, 'the same placements')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} reads`)
})
