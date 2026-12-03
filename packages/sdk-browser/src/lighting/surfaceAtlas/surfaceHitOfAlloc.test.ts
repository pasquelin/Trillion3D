// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { surfaceFieldOf, surfaceHitOf } from './frame.ts'

// A pass that binds the field or the cache's hit alone (the traced reflections, the sampled
// lights, the cache's own lighting) reads it each image with no record made around it, where
// `surfaceHitReads` with no record to write made one each image.
test("the field and the cache's hit read alone each image allocate nothing", () => {
  const field = {}
  const hit = {}
  const rt = {
    distanceFields: { scene: field },
    surfaceAtlas: { hit: { resources: () => hit } },
  } as unknown as WebgpuPagesRuntime
  const device = {} as GPUDevice
  let other = 0
  const bytes = grown(() => {
    if (surfaceFieldOf(rt, device) !== field) other++
    if (surfaceHitOf(rt, device, WORD_LIGHT_FORMAT) !== hit) other++
  }, [surfaceFieldOf, surfaceHitOf])
  assert.equal(other, 0, 'the session field and hit')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
