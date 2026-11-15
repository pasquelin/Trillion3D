// The meshes' field scene asks its one bind group over its resources at each frame with nothing
// allocated (`createSceneGroup.over`): what the group names is written in place into its identity's
// `next` and compared there — where each frame made a list of the six resources and a closure to
// compare it with the one held. Measured as the optimiser compiles it, escape analysis off, on a
// process of its own (`heapGrowth.fixture.ts`, imported first): an object made a frame weighs
// sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { AtlasGpu } from './atlasGpu.ts'
import { createSceneGroup } from './sceneParts.ts'

test('a frame that asks the scene’s bind group over the same resources allocates nothing', () => {
  let made = 0
  const device = { createBindGroup: () => ({ made: ++made }) }
  const resources = {
    sceneBuffer: {},
    records: { assets: {}, table: {} },
    brickTexture: {},
  } as unknown as AtlasGpu
  const objects = { bounds: {}, data: {} }
  const group = createSceneGroup(device as never, {} as GPUBindGroupLayout, objects as never)
  assert.equal(group.over(resources), true, 'made at the first frame')
  let moved = 0
  const bytes = grown(() => {
    if (group.over(resources)) moved++
  }, [group.over])
  assert.equal(moved, 0, 'the same group at every frame')
  assert.equal(made, 1)
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
