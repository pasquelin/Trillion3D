// What the pass's uniform says the layers give the history to follow (`TaaView.layers`,
// `writeLayers`): the layers' own motion where they drew it, the refraction where a refracting layer's
// distortion was drawn, that surfaces may move apart (`z`, the history update's box,
// `otherSurface`), on an image the velocity stage found not still (`Velocity.still`: the camera, a
// placement, a deformation or the resources moved) — never on a still one, whose vectors are none —,
// and how far a still pixel's history reaches past one as the pass tells it (`w`, `stillReach`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { writeTaaView, type TaaLayerTerms } from './view.ts'
import { createTaaFrameState } from './frameState.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** The layers' word the uniform holds for an image under a camera that stood, with the layers'
 *  `terms`. */
function layersWord(terms: TaaLayerTerms | undefined) {
  const { device, writes } = fakeDevice()
  const state = createTaaFrameState()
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
    undefined,
    1,
    undefined,
    undefined,
    terms,
  )
  const u = writes.at(-1)!.data as Float32Array
  return [...u.subarray(TAA_VIEW.at.layers, TAA_VIEW.at.layers + 4)]
}

test('on a still image the layers give the history nothing to follow, whatever they drew, and no reach where none is told', () => {
  assert.deepEqual(layersWord({ motion: true, refracted: true, still: true }), [0, 0, 0, 0])
  assert.deepEqual(layersWord(undefined), [0, 0, 0, 0], 'none told')
})

test('the refraction is followed where the distortion was drawn on an image that is not still, whose surfaces may move apart (z)', () => {
  // A skinned or ragdoll character behind the pane, deformed by the GPU, the camera and every
  // placement standing: the velocity stage's verdict alone says the image moves.
  assert.deepEqual(layersWord({ motion: false, refracted: true, still: false }), [0, 1, 1, 0])
  assert.deepEqual(
    layersWord({ motion: false, refracted: false, still: false }),
    [0, 0, 1, 0],
    'no distortion drawn: the surfaces may still move apart',
  )
})

test("the layers' own motion is followed where they drew it, on an image that is not still, whose surfaces may move apart (z)", () => {
  assert.deepEqual(layersWord({ motion: true, refracted: false, still: false }), [1, 0, 1, 0])
})

test('the word tells an image where something moves by itself from one whose view alone moves (z)', () => {
  const moving = { motion: false, refracted: false, still: false }
  assert.deepEqual(layersWord({ ...moving, movers: true }), [0, 0, 2, 0])
  assert.deepEqual(layersWord({ ...moving, movers: false }), [0, 0, 1, 0])
  assert.deepEqual(layersWord({ ...moving, movers: true, still: true }), [0, 0, 0, 0])
})

// The reach the pass tells: none on a still image, which `layersOf` decides (`stillReach.test.ts`).
test("the word carries how far a still pixel's history reaches past one whole history as told (w)", () => {
  const reaching = { motion: false, refracted: false, reach: 1.5 }
  assert.deepEqual(layersWord({ ...reaching, still: false }), [0, 0, 1, 1.5])
  assert.deepEqual(layersWord({ ...reaching, still: true }), [0, 0, 0, 1.5])
})
