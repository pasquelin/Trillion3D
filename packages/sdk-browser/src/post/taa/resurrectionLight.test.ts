// The ratio of this image's light to the frame a pixel is resurrected from (`TaaView.resurrection.y`,
// `writeHistory`) is the one shared factor every history kept under another pre-exposure takes
// (`exposureChange`): this image's pre-exposure over the frame's, and one where either is unknown.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { writeTaaView, type TaaHistoryTerms } from './view.ts'
import { createTaaFrameState } from './frameState.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { TEMPORAL_DEFAULTS } from '../../../../sdk-core/src/contracts/temporalOptions.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

const HISTORY: TaaHistoryTerms = {
  width: 8,
  height: 8,
  scale: 1,
  field: false,
  fieldSpeed: 0,
  resurrects: true,
  settings: TEMPORAL_DEFAULTS,
}

/** The light ratio the uniform holds for an image at pre-exposure `pre` that may resurrect from a
 *  frame kept at `kept`. */
function resurrectionLight(pre: number, kept: number) {
  const { device, writes } = fakeDevice()
  const state = createTaaFrameState()
  state.ring.frames[state.slices.resurrection].preExposure = kept
  const camera = {
    viewProjection: Float64Array.from(IDENTITY_MATRIX4),
    eye: Float64Array.from([1, 2, 3]),
    projection: IDENTITY_MATRIX4,
  } as unknown as EngineCamera
  writeTaaView(
    device,
    {} as GPUBuffer,
    state,
    camera,
    [8, 8],
    [8, 8],
    [8, 8],
    false,
    false,
    false,
    null,
    0,
    undefined,
    undefined,
    1,
    HISTORY,
    pre,
  )
  const u = writes.at(-1)!.data as Float32Array
  return u[TAA_VIEW.at.resurrection + 1]
}

test("the resurrected frame's light is brought to this image's pre-exposure", () => {
  assert.equal(resurrectionLight(2, 0.5), 4)
  assert.equal(resurrectionLight(0.25, 1), 0.25)
})

test('a frame kept under no known pre-exposure is taken as it is, never at an infinite ratio', () => {
  assert.equal(resurrectionLight(2, 0), 1)
  assert.equal(resurrectionLight(0, 1), 1)
})
