// Under a camera that stood since the image the history holds — its view-projection that image's to
// the bit (`cameraStood`) —, no point moved by the camera alone: the pass's uniform says so
// (`TaaView.draws.y`, `writeTaaView`), its parallax none, and the camera's motion of a point is
// none, exactly (`cameraMotion`, `nearestSurfaceWgsl.ts`), where the reprojection through the two
// matrices, each rounded to the uniform's floats, leaves a residue that every pass reading the
// motion carried; the flicker measure's parallax share is not measured there (`isMoving`).
// Mutant, red on the exact none: `cameraMotion` without its first line
// (`if(view.draws.y!=0u){return vec3f(0.0);}`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { writeTaaView } from './view.ts'
import { createTaaFrameState } from './frameState.ts'
import { velocityShader } from './nearestVelocityWgsl.ts'
import { SURFACE_VELOCITY_WGSL } from './surfaceVelocityWgsl.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { perspectiveProjection } from '../../../../math/src/projection/camera.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** A view-projection, column-major, each entry rounded to a float as the uniform holds it: a
 *  perspective of 47° at 1.37, the eye turned 0.37 rad about y and set off the origin. */
const VIEW_PROJECTION = (() => {
  const [c, s] = [Math.cos(0.37), Math.sin(0.37)]
  const view = Float64Array.from([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0.3, -1.2, 4.7, 1])
  const projection = perspectiveProjection(new Float64Array(16), 47, 1.37, 0.1, 1)
  return Float64Array.from(multiplyMatrix4(new Float64Array(16), projection, view), Math.fround)
})()

/** The uniform's word of the camera standing and its parallax, the last image drawn under the
 *  view-projection `before` from `lastEye`, this one under `now` from the eye (1, 2, 3). */
function standing(before: Float64Array, now: Float64Array, lastEye = [1, 2, 3]) {
  const { device, writes } = fakeDevice()
  const state = createTaaFrameState()
  state.hasHistory = true
  state.before = { image: 1, viewProjection: before, eye: Float64Array.from(lastEye) }
  const camera = {
    viewProjection: now,
    eye: Float64Array.from([1, 2, 3]),
    projection: now,
  } as unknown as EngineCamera
  writeTaaView(device, {} as GPUBuffer, state, camera, [8, 8], [8, 8], [8, 8], false)
  const data = writes.at(-1)!.data as Float32Array
  const words = new Uint32Array(data.buffer, data.byteOffset, data.length)
  const { draws, parallax } = TAA_VIEW.at
  return { stood: words[draws + 1], parallax: [...data.subarray(parallax, parallax + 4)] }
}

test('the uniform says the camera stood where its view-projection is the last one to the bit, its parallax none', () => {
  assert.deepEqual(standing(VIEW_PROJECTION, VIEW_PROJECTION.slice()), {
    stood: 1,
    parallax: [0, 0, 0, 0],
  })
  // The view-projection to the bit is the camera: an eye that moved by less leaves no parallax.
  assert.deepEqual(
    standing(VIEW_PROJECTION, VIEW_PROJECTION.slice(), [1, 2, 3.25]).parallax,
    [0, 0, 0, 0],
  )
  const moved = VIEW_PROJECTION.slice()
  moved[12] = Math.fround(moved[12]! + 1e-3)
  const turned = standing(VIEW_PROJECTION, moved, [1, 2, 3.25])
  assert.equal(turned.stood, 0, 'a view-projection a bit apart is a camera that moved')
  assert.ok(
    turned.parallax.some((v) => v !== 0),
    'and its eye’s move is its parallax',
  )
})

type Motion = { cameraMotion: (screen: number[], z: number) => number[] }

/** `cameraMotion` of the shipped program, the camera standing (`stood` 1) or not, under a last
 *  view-projection that is this one's: the inverse of the one rounded, rounded in its turn. */
function cameraMotionOf(stood: number) {
  const inverse = invertMatrix4(new Float64Array(16), VIEW_PROJECTION).map(Math.fround)
  const fields: Record<string, unknown> = {
    prevViewProj: new Mat([...VIEW_PROJECTION]),
    invViewProj: new Mat([...inverse]),
    draws: [0, stood, 0, 0],
  }
  const view = new Proxy(fields, { get: (all, name: string) => all[name] ?? [0, 0, 0, 0] })
  return shaderRun<Motion>(velocityShader(), ['cameraMotion'], { view }).cameraMotion
}

/** Points of the screen and their depths, the background's (0) among them. */
const POINTS: readonly [number[], number][] = [
  [[0.31, -0.47], 0.0123],
  [[-0.83, 0.62], 0.5],
  [[0.05, 0.9], 0.97],
  [[0.7, 0.2], 0],
]

test('under a still camera, the reprojection through the two rounded matrices leaves a residue', () => {
  const motion = cameraMotionOf(0)
  assert.ok(
    POINTS.some(([screen, z]) => motion(screen, z).some((v) => v !== 0)),
    'some point of a camera that did not move reads a motion',
  )
})

test('a camera that stood moved no point by itself: its motion is none, exactly', () => {
  const motion = cameraMotionOf(1)
  for (const [screen, z] of POINTS) assert.deepEqual([...motion(screen, z)], [0, 0, 0])
})

test("a surface that does not move is moved by the camera's motion alone, and the flicker measure reads no parallax under a camera that stood", () => {
  assert.match(
    SURFACE_VELOCITY_WGSL,
    /fn surfaceMotion\([^)]*\)->vec3f\{\n if\(!moves\)\{return cameraMotion\(screen,z\);\}/,
  )
  const program = velocityShader()
  assert.match(
    program,
    /fn cameraMotion\(screen:vec2f,z:f32\)->vec3f\{\n if\(view\.draws\.y!=0u\)\{return vec3f\(0\.0\);\}/,
  )
  assert.match(
    program,
    /fn isMoving\([^)]*\)->f32\{[^]*?if\(view\.draws\.y!=0u\)\{return moving;\}\n let here=/,
  )
})
