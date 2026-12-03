// The resolution a frame's classic cascades are drawn at (`classicCascadeResolution`), read at each
// frame as the projection is set up, is worked with nothing allocated: the atlas's size of the
// settings handed whole, into a held record (`atlasBudgetOf`), the resolution handed back as a
// 32-bit integer (`cascadeResolutionIn`) — where each frame made the atlas's size and boxed the
// resolution. Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made a frame weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { atlasBudgetOf, classicCascadeResolution } from './atlasBudget.ts'

test('the classic cascades’ resolution is read at each frame with nothing allocated, the atlas’s size as before', () => {
  const shadows = {
    ...PAGED_SHADOW_DEFAULT_SHADOWS,
    shadowCacheWholeScene: true,
    shadowWholeSceneCacheMb: 150,
  }
  const resolution = classicCascadeResolution(shadows, 16384)
  assert.deepEqual(atlasBudgetOf(16384, shadows, { side: 0, pages: 0 }), {
    side: 4352,
    pages: 1,
  })
  assert.ok(resolution > 0 && Number.isInteger(resolution))
  let other = 0
  const bytes = grown(() => {
    if (classicCascadeResolution(shadows, 16384) !== resolution) other++
  }, [classicCascadeResolution, atlasBudgetOf])
  assert.equal(other, 0, 'the same resolution at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
