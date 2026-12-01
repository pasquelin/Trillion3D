// A whole read of the roots that finds them as they stood allocates nothing while roots await their run-time field, the builds that
// end followed (`EndedFields`): each tree's record of the roots awaiting it (`AwaitedTree`) is written over, never made again, its
// arrays only growing (#1606). Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
// Mutant, red: in `awaiting`, the record made anew at each whole read (`if (!held)` as `if (!held || held.whole !== awaited.whole)`).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RayTracingTree } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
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

test('a whole read of the roots as they stood, roots of eight trees awaiting their fields, allocates nothing', () => {
  const trees = Array.from({ length: 8 }, () => ({}) as RayTracingTree)
  const roots: TrackedRoot[] = Array.from({ length: 64 }, (_, k) => {
    const root = rootAt(k * 10)
    return k % 2 ? { ...root, runtime: true, rayTracing: trees[(k >> 1) % 8] } : root
  })
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas, () => undefined, ended)
  const moving = () => false
  tracker.sync(roots, moving, 0, 1e9)
  let epoch = 0
  const bytes = grown(() => tracker.sync(roots, moving, ++epoch, 1e9), [tracker.sync])
  assert.equal(tracker.objects.length, 32, 'the compiled roots placed, the others awaiting')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} reads`)
})
