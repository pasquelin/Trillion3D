// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { OBJECT_SHADOW_PARAM_FLOATS } from './objectShadowProjectWgsl.ts'
import { writeParams } from './objectShadowProject.ts'

// A draw's uniform of the per-object shadows takes the image's depth terms into a list held once
// (`capsuleDepthTerms`'s `out`), where each draw made one.

test('a draw uniform is written allocating nothing', () => {
  const out = new Float32Array(OBJECT_SHADOW_PARAM_FLOATS)
  const image = {
    view: [640, 480] as const,
    projection: [],
    world: new Float64Array(16).fill(1),
    perspective: true,
    near: 0.1,
    far: 100,
  }
  const range = { first: 3, count: 2 }
  const clipToView = new Float64Array(16)
  writeParams(out, 0, image, range, 1, clipToView)
  assert.equal(out[36], Math.fround(0.1))
  const bytes = grown(() => writeParams(out, 0, image, range, 1, clipToView), [writeParams])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} draws`)
})
