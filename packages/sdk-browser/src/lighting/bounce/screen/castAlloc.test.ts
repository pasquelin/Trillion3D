// Where the indirect light comes from (`indirectSourceOf`) is asked at every lit image, by every
// reader of the bounce: with the reservoirs asked, whether they cast through the scene's triangles
// is read from the context's settings into one record (`castsThroughTriangles`), nothing made —
// measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first). The context is tracked, as the session's is
// (`trackSettings`): its settings are read once, then held until a write.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { trackSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { indirectSourceOf } from './cast.ts'

test('the indirect source is read without creating anything, the reservoirs asked', () => {
  const rt = {
    context: trackSettings({
      finalGatherMethod: 'reservoirs',
      screenProbeSceneTraces: true,
      screenProbeHardwareRayTracing: true,
    }),
  } as unknown as WebgpuPagesRuntime
  assert.equal(indirectSourceOf(rt), 'reservoirs')
  let reservoirs = 0
  const image = () => void (indirectSourceOf(rt) === 'reservoirs' && reservoirs++)
  const bytes = grown(image, [image, indirectSourceOf]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
  assert.ok(reservoirs > 0)
})
