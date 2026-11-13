// What the pass's uniform says the layers give the history to follow (`TaaView.layers`,
// `writeLayers`): the layers' own motion where they drew it, the refraction where a refracting layer's
// distortion was drawn in an image whose camera or some placement moved — never in an image where
// nothing moves, so a still view reads what it read before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { writeTaaView, type TaaLayerTerms } from './view.ts'
import { createTaaFrameState } from './frameState.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** The layers' word the uniform holds for an image of camera `cam` after one of camera `before`,
 *  `moved` whether a placement moved, with the layers' `terms`. */
function layersWord(
  before: { viewProjection: number[]; eye: number[] },
  cam: { viewProjection: number[]; eye: number[] },
  moved: boolean,
  terms: TaaLayerTerms | undefined,
) {
  const { device, writes } = fakeDevice()
  const state = createTaaFrameState()
  state.before = {
    ...state.before,
    viewProjection: Float64Array.from(before.viewProjection),
    eye: Float64Array.from(before.eye),
  }
  const camera = {
    viewProjection: Float64Array.from(cam.viewProjection),
    eye: Float64Array.from(cam.eye),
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
    moved,
    false,
    false,
    null,
    0,
    undefined,
    undefined,
    1,
    undefined,
    1,
    undefined,
    undefined,
    terms,
  )
  const u = writes.at(-1)!.data as Float32Array
  return [...u.subarray(TAA_VIEW.at.layers, TAA_VIEW.at.layers + 4)]
}

const STILL = { viewProjection: [...IDENTITY_MATRIX4], eye: [1, 2, 3] }
const TURNED = { viewProjection: [...IDENTITY_MATRIX4].map((v, k) => (k === 12 ? 0.25 : v)), eye: [1, 2, 3] }
const WALKED = { viewProjection: [...IDENTITY_MATRIX4], eye: [1, 2, 3.5] }

test('in an image where nothing moves the layers give the history nothing to follow, whatever the distortion drew', () => {
  assert.deepEqual(layersWord(STILL, STILL, false, { motion: false, refracted: true }), [0, 0, 0, 0])
  assert.deepEqual(layersWord(STILL, STILL, false, undefined), [0, 0, 0, 0], 'none told')
})

test('the refraction is followed where the distortion was drawn and the camera or a placement moved', () => {
  const refracted = { motion: false, refracted: true }
  assert.deepEqual(layersWord(STILL, TURNED, false, refracted), [0, 1, 0, 0], 'the view turned')
  assert.deepEqual(layersWord(STILL, WALKED, false, refracted), [0, 1, 0, 0], 'the eye walked')
  assert.deepEqual(layersWord(STILL, STILL, true, refracted), [0, 1, 0, 0], 'a placement moved')
  assert.deepEqual(
    layersWord(STILL, TURNED, true, { motion: false, refracted: false }),
    [0, 0, 0, 0],
    'no distortion drawn',
  )
})

test("the layers' own motion is followed where they drew it", () => {
  assert.deepEqual(layersWord(STILL, TURNED, false, { motion: true, refracted: false }), [1, 0, 0, 0])
})
