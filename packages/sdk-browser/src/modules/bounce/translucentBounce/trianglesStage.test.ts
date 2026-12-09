// The cones cast through the scene's triangles: no stage in an image whose scene trace hold was dropped.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TranslucentBounceValues } from '../../../../../sdk-core/src/contracts/translucentBounceOptions.ts'
import { createMaskHold } from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import { tracedRuntime } from '../gatherRuntime.fixture.ts'
import type { TranslucentBounceState } from './gpu.ts'
import { trianglesStageOf } from './trianglesStage.ts'

test('a hold dropped leaves the cones to the distance field: no stage, nothing thrown', () => {
  const hold = createMaskHold()
  hold.dispose()
  const rt = tracedRuntime(2, hold)
  const values = {
    translucentBounceTraceFromVolume: true,
    translucentBounceHardwareRayTracing: true,
  } as TranslucentBounceValues
  assert.equal(
    trianglesStageOf(
      rt,
      {} as GPUDevice,
      {} as TranslucentBounceState,
      values,
      'rgba16float',
      'rgba16f' as never,
    ),
    undefined,
  )
})
