// THE RENDER FRAME, AND WHAT IT MUST BOTH CHANGE AND NOT CHANGE.
//
// A scene far from the world origin jittered: `view · world` was composed in single precision,
// where two numbers of the order of 50 km that almost cancel leave only a few millimetres of
// correct digits, and the cancellation did not fall in the same place from frame to frame. The
// CPU now subtracts the eye position in double precision, before any rounding.
//
// These proofs hold in two sentences. FAR: the same scene, placed at the origin then at 50 km,
// sends exactly the same numbers. AT THE ORIGIN: where the eye is already at world zero, nothing
// changes by a bit — that is what guarantees already-rendered frames keep their pixels.
//
// Coordinates are multiples of 1/8 and the offset is 50 000: their sums are exact in double,
// so the expected equality is that of recentering and not of a lenient rounding.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { worldToRenderOrigin } from '../../../math/src/projection/renderOrigin.ts'
import { cameraSelectionUniforms } from '../gpu/core/selection.ts'
import { engineCamera } from './camera.fixture.ts'
import { readCameraWorld } from './world.ts'
import { createEngineCamera, holdCameraWorld } from './engineCamera.ts'

const FAR_OFFSET: [number, number, number] = [50000, 50000, 50000]
/** Pose of the primitive, of the eye and of its target, in multiples of 1/8. */
const POSE: [number, number, number] = [3.25, -1.5, 2.125],
  EYE: [number, number, number] = [-2.75, 1.875, 9.5],
  TARGET: [number, number, number] = [0.5, -0.25, 0.75]

/** Number-for-number equality. `===` rather than a deep compare: two zeros of opposite
 *  signs are the same number, and nothing in a matrix distinguishes them. */
function sameNumbers(actual: ArrayLike<number>, expected: ArrayLike<number>, label: string) {
  assert.equal(actual.length, expected.length, `${label}: lengths`)
  for (let i = 0; i < expected.length; i++)
    assert.ok(actual[i] === expected[i], `${label}, term ${i}: ${actual[i]} ≠ ${expected[i]}`)
}

/** What a frame sends to the cut kernel for a scene offset by `offset`: the sixteen
 *  single-precision numbers of a world matrix brought back to the eye, and the camera uniforms. */
function sentAt(offset: readonly [number, number, number]) {
  const camera = G.perspectiveCamera(55, 16 / 9, 0.5, 1000)
  camera.position.set(EYE[0] + offset[0], EYE[1] + offset[1], EYE[2] + offset[2])
  camera.lookAt(TARGET[0] + offset[0], TARGET[1] + offset[1], TARGET[2] + offset[2])
  camera.updateMatrixWorld(true)
  const cam = engineCamera(camera)
  const world = new Matrix4()
    .makeRotationY(0.7)
    .setPosition(POSE[0] + offset[0], POSE[1] + offset[1], POSE[2] + offset[2])
  const worlds = new Float32Array(16)
  worldToRenderOrigin(worlds, world.elements, cam.eye)
  return { cam, world, worlds, uniforms: cameraSelectionUniforms(cam, 1, [1280, 720]) }
}

test('same scene at the origin and at 50 km: the sent matrices are identical bit for bit', () => {
  const near = sentAt([0, 0, 0]),
    farAway = sentAt(FAR_OFFSET)
  sameNumbers(farAway.worlds, near.worlds, 'world matrix brought back to the eye')
  sameNumbers(farAway.uniforms.view, near.uniforms.view, 'relative view')
  sameNumbers(farAway.uniforms.planes, near.uniforms.planes, 'relative planes')
})

test('the published frame origin is the eye world position, not a zero', () => {
  const farAway = sentAt(FAR_OFFSET)
  sameNumbers(
    farAway.uniforms.cameraWorld,
    [EYE[0] + FAR_OFFSET[0], EYE[1] + FAR_OFFSET[1], EYE[2] + FAR_OFFSET[2]],
    'render-frame origin',
  )
})

test('camera at the world origin: nothing changes by a bit', () => {
  const camera = G.perspectiveCamera(55, 16 / 9, 0.5, 1000)
  camera.lookAt(TARGET[0], TARGET[1], TARGET[2])
  camera.updateMatrixWorld(true)
  const cam = engineCamera(camera)
  sameNumbers(cam.eye, [0, 0, 0], 'the eye is at world zero')
  sameNumbers(cam.viewRelative, cam.view, 'the relative view IS the view')
  sameNumbers(cam.planesRelative, cam.planes, 'the relative planes ARE the planes')
  const world = new Matrix4().makeRotationZ(-0.4).setPosition(POSE[0], POSE[1], POSE[2])
  const broughtBack = worldToRenderOrigin(new Float64Array(16), world.elements, cam.eye)
  sameNumbers(broughtBack, world.elements, 'the world matrix is returned as-is')
})

test('relative view × relative world yields the absolute composition, where f32 gives up', () => {
  const farAway = sentAt(FAR_OFFSET)
  const expected = multiplyMatrix4(
    new Float64Array(16),
    farAway.cam.view,
    Float64Array.from(farAway.world.elements),
  )
  const relativeWorld = worldToRenderOrigin(
    new Float64Array(16),
    farAway.world.elements,
    farAway.cam.eye,
  )
  const actual = multiplyMatrix4(new Float64Array(16), farAway.cam.viewRelative, relativeWorld)
  for (let i = 0; i < 16; i++)
    assert.ok(
      Math.abs(actual[i]! - expected[i]!) <= 1e-9,
      `term ${i}: ${actual[i]} ≠ ${expected[i]} — the composition changed result`,
    )
})

test('a held view keeps its render frame: holdCameraWorld copies it too', () => {
  const source = sentAt(FAR_OFFSET).cam,
    heldCamera = holdCameraWorld(createEngineCamera(), source)
  sameNumbers(heldCamera.viewRelative, source.viewRelative, 'held relative view')
  sameNumbers(heldCamera.viewProjectionRelative, source.viewProjectionRelative, 'view-projection')
  sameNumbers(heldCamera.planesRelative, source.planesRelative, 'held relative planes')
  // The source is rewritten by the next frame: the held copy still describes its own.
  const before = [...heldCamera.viewRelative]
  const tournee = G.perspectiveCamera(55, 16 / 9, 0.5, 1000)
  tournee.lookAt(1, 2, 3)
  tournee.updateMatrixWorld(true)
  readCameraWorld(source, tournee)
  assert.notDeepEqual([...source.viewRelative], before, 'witness: the source has indeed changed')
  sameNumbers(heldCamera.viewRelative, before, 'the held copy has not moved')
})
