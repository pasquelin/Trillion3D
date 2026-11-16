// A classic frame's atlas is the frame scratch's own record, its fields written again at each frame
// (`atlasFrameOf`), where each frame made one. Measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object made a
// frame weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { atlasFrameOf } from './pagedShadowEncode.ts'

test('a classic frame finds its atlas in the scratch, written again: it allocates nothing', () => {
  const buffer = {} as GPUBuffer
  const placed = { placed: 2 }
  const pagedShadow = {
    marking: { atlasBuffer: () => buffer },
    res: { layout: { cacheEnabled: true } },
  } as unknown as Parameters<typeof atlasFrameOf>[0]
  const scratch = {
    marking: { dense: { atlas: placed } },
    atlas: { plan: undefined, buffer: undefined, mapCount: 0, cached: false },
  } as unknown as Parameters<typeof atlasFrameOf>[1]
  const plan = { projectionCount: 5 }
  const atlas = atlasFrameOf(pagedShadow, scratch, plan)!
  assert.deepEqual(
    [atlas.plan, atlas.buffer, atlas.mapCount, atlas.cached],
    [placed, buffer, 5, true],
    'the frame’s plan, buffer, maps and layers',
  )
  let other = 0
  const bytes = grown(() => {
    if (atlasFrameOf(pagedShadow, scratch, plan) !== atlas) other++
  }, [atlasFrameOf])
  assert.equal(other, 0, 'the same record at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
