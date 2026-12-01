// A whole read of the roots that finds them as they stood allocates nothing on the engine's own path, the builds that end followed
// (`EndedFields`, `frame.ts`), no root awaiting its field: the trees awaited are written over, never cleared — `Map.clear` makes a
// table anew even for an empty map, 152 bytes a read (#1606). Measured as the optimiser compiles it, escape analysis off, on a
// process of its own (`heapGrowth.fixture.ts`, imported first); `objectTrackerRereadAlloc.test.ts` measures the path without them,
// `objectTrackerRereadAwaitedAlloc.test.ts` the path with roots awaiting.
// Mutant, red: `if (awaited.byTree.size) awaited.byTree.forEach(stale)` as `awaited.byTree.clear()`.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { createObjectTracker, type EndedFields, type TrackedRoot } from './objectTracker.ts'
import { atlas, field, rootAt } from './objectTracker.fixture.ts'
import { readTo, type Fields } from './runtime/fieldLine.ts'

const NONE: readonly never[] = []
// A whole read lets go of the trees ended up to the version it read, through the fields' own step.
const line = { closed: [], closedFrom: 0 } as unknown as Fields
const ended: EndedFields = {
  version: 0,
  endedSince: () => NONE,
  readTo: (read) => readTo(line, read),
}

test('a whole read of the roots as they stood, the builds followed and none awaited, allocates nothing', () => {
  const tiles = [field, { ...field, tile: 1 }] as MeshField[]
  const cell = { ...field, mesh: 9, hlodCell: true } as MeshField
  const built = { ...field, mesh: -1 } as MeshField
  const roots: TrackedRoot[] = Array.from({ length: 64 }, (_, k) => {
    const root = rootAt(k * 10)
    if (k % 4 === 1) return { ...root, runtime: true }
    if (k % 4 === 2) return { ...root, field: cell, instance: k & 4, standsFor: 0 }
    return root
  })
  const tracker = createObjectTracker(new Map([[0, tiles]]), atlas, () => built, ended)
  const moving = () => false
  tracker.sync(roots, moving, 0, 1e9)
  const placed = tracker.objects.length
  let epoch = 0
  const bytes = grown(() => tracker.sync(roots, moving, ++epoch, 1e9), [tracker.sync])
  assert.equal(placed, 96, 'two tiles of each compiled root, a field of each other')
  assert.equal(tracker.objects.length, placed, 'the same placements')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} reads`)
})
