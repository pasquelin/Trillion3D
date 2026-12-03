// Which screen hits of a reflected ray the scene stage is asked for first (`reflectionSceneAnswers`, `seen.ts`): those on a surface the
// fields hold, within their box, where the field draws what the ray's lobe shows — a mirror's stay the screen's. Shipped WGSL run as
// JavaScript (`shaderRun`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { Vec3 } from '../../../../math/src/vector/vectorTuple.ts'
import { DISTANCE_FIELD_REPRESENTATION_FLAG } from '../../lighting/distanceField/representationWgsl.ts'
import { reflectionStagesWgsl } from '../../lighting/reflections/wgsl.ts'
import { reflectionSceneTraceWgsl } from './sceneTrace.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'

const PROGRAM = wgslModule(
  reflectionStagesWgsl(1, reflectionSceneTraceWgsl(WORD_LIGHT_FORMAT, false)),
)

/** The trace's field sizes: the finest clipmap's half voxel, 25 m over 252 voxels, and a half voxel of 2 / 252 per metre from the eye at most. */
const FIELD = { fieldVoxel: 25 / 252, fieldSlope: 2 / 252 }

/** What a view is run with: the field's half voxels, its box, whether the hit's surface has a field. */
type Asked = { field?: typeof FIELD; reach?: number; held?: boolean }

/** Whether the scene stage is asked first for the hit at `at` of the ray from `P` of cone angle `cone`, the eye at the origin, a pixel spanning
 *  2.8 mrad there (a 0.354 scale's). */
function answers(P: Vec3, at: Vec3, cone: number, options: Asked = {}) {
  const { field = FIELD, reach = 800, held = true } = options
  return shaderRun<{
    reflectionSceneAnswers: (P: Vec3, at: Vec3, H: number[], cone: number) => boolean
  }>(PROGRAM, ['reflectionSceneAnswers'], {
    reflectionView: { fieldReach: reach, eyeSpread: 0.0028, ...field },
    view: { camera: [0, 0, 0, 1], display: [0, 0, 0, 0] },
    reflectionDone: () => true,
    surfaceFlagsAt: () => (held ? DISTANCE_FIELD_REPRESENTATION_FLAG : 0),
  }).reflectionSceneAnswers(P, at, [0, 0], cone)
}

/** A lake pixel 20 m off, and a tower it mirrors 400 m off, where the field's half voxel is 3.2 m at most (1.6 m in its clipmap). */
const LAKE: Vec3 = [20, 0, 0]
const TOWER: Vec3 = [400, 0, 0]

test('a mirror’s screen hit stays the screen’s where the field’s voxels are wider than the footprint of its ray: the surface itself, flipped, in place, lit (kills: reflectionSceneAnswers without the field’s resolution)', () => {
  // The footprint of a mirror's ray there is 1.07 m: the field would draw the tower as blocks.
  assert.equal(answers(LAKE, TOWER, 1e-5), false)
  // Near the eye too: 1 m of ray spans 2.8 mm, the finest clipmap's half voxel 9.9 cm.
  assert.equal(answers([2, 0, 0], [3, 0, 0], 1e-5), false)
})

test('a rough lobe’s screen hit on what the fields hold within their box is the scene stage’s, where the field draws its footprint: the reflection does not follow what the camera sees', () => {
  // A cone of 0.1 rad spans 39 m at the tower.
  assert.equal(answers(LAKE, TOWER, 0.1), true)
  // Just wide enough, and just not: the bound at 400 m is 3.17 m, the footprint tan(0.0028 + cone) · 380 m.
  const cone = (radius: number) => Math.atan(radius / 380) - 0.0028
  assert.equal(answers(LAKE, TOWER, cone(3.2)), true)
  assert.equal(answers(LAKE, TOWER, cone(3.1)), false)
  // Past the fields' box, or on a surface no field stands for, the screen's whatever the lobe.
  assert.equal(answers(LAKE, TOWER, 0.1, { reach: 300 }), false)
  assert.equal(answers(LAKE, TOWER, 0.1, { held: false }), false)
})

test('with no field marched (the scene’s triangles answer instead) the bound is none: every hit on what the scene holds is the scene stage’s, a mirror’s too', () => {
  assert.equal(answers(LAKE, TOWER, 1e-5, { field: { fieldVoxel: 0, fieldSlope: 0 } }), true)
})

test('the screen stage tells it the ray’s cone and its point', () => {
  assert.ok(
    PROGRAM.includes(
      'reflectionSceneAnswers(P,worldAt(H.xy,reflectionPlaneDepth(H.xy,marched.pixel,marched.plane)),H.xy,cone)',
    ),
  )
  assert.ok(
    PROGRAM.includes(
      'let seen=reflectionSeen(P,N,reflectionRayLobe(lobe),cone,aimed.ray,aimed.bias,marched,coord);',
    ),
  )
})
