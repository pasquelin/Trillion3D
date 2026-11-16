// A probe's ray that leaves its surface and that the field says meets that same surface again, in its near fade (`traceSceneWgsl.ts`,
// `spMarch`, `spMetOwnSurface`; #1598): the field of a level is as thick as its texel, and a ray leaving a flat face at a slant stays
// within that texel of the face as long as the slant is low — a van's rear face at 67 m, its rays at 60° and 85° meeting it again 29 to
// 38 cm on, faded to nothing: more than half its rays black, the face dark and blotchy where the truth is a uniform grey. Such a hit is
// the probe's own surface: the ray is answered as one that met nothing. A ray into the surface, a hit past the fade, one on another
// surface — a wall across a corner — are answered as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import { traceSceneShader } from './traceSceneWgsl.ts'

const program = traceSceneShader(8, [4, 4], false, [], undefined, false)

type March = {
  lighting: Vec3
  hit: boolean
  distance: number
  point: Vec3
  instance: number
  face: Vec3
  voxel: number
  near: boolean
}
const unit = (v: Vec3): Vec3 => {
  const length = Math.hypot(...v)
  return v.map((c) => c / length) as Vec3
}

/** The probe at the origin on a face toward +z (`foliage`: a leaf, lit through its back). */
const probe = (foliage = false) => ({
  P: [0, 0, 0],
  depth: 67,
  N: [0, 0, 1],
  speed: 0.5,
  foliage,
  hair: false,
})
/** A near hit (the field's texel 25 cm) at `point` on a face of normal `face`, its light the van's own. */
const hitAt = (point: Vec3, face: Vec3, near = true): March => ({
  lighting: [0.07, 0.07, 0.07],
  hit: true,
  distance: Math.hypot(...point),
  point,
  instance: 2100,
  face,
  voxel: 0.25,
  near,
})

/** What `spMarch` answers for the ray along `d` of the probe `p`, the field's march answering `march`. */
function marched(d: Vec3, march: March, p = probe()) {
  const { spMarch } = shaderRun<{ spMarch: (...args: unknown[]) => March }>(program, ['spMarch'], {
    sp: { scene: [0.05, 0.01] },
    spMarchRay: () => march,
  })
  return spMarch(p, d, 0.0001, 20, [0, 0], 8)
}

const LEAVING = unit([1, 0, 0.5])
const INTO = unit([1, 0, -0.5])

test('a ray leaving its surface that the field says meets it again in the near fade met nothing', () => {
  const own = marched(LEAVING, hitAt([0.3, 0, 0.1], [0, 0, 1]))
  assert.equal(own.hit, false, 'its own face, 10 cm off its plane')
  assert.deepEqual(own.lighting, [0, 0, 0])
  // A leaf's ray through its back, meeting the leaf's back again.
  assert.equal(
    marched(INTO, hitAt([0.3, 0, -0.05], [0, 0, -1]), probe(true)).hit,
    false,
    'a leaf through its back',
  )
})

test('any other hit is answered as before: a wall across a corner, past the fade, off the plane, turned, into the surface', () => {
  for (const [name, d, march, p] of [
    ['a wall across a corner', LEAVING, hitAt([0.3, 0, 0.05], [-1, 0, 0]), probe()],
    ['past the fade', LEAVING, hitAt([0.6, 0, 0.3], [0, 0, 1], false), probe()],
    ['a surface two texels off the plane', LEAVING, hitAt([0.3, 0, 0.6], [0, 0, 1]), probe()],
    [
      'a face turned 70°',
      LEAVING,
      hitAt([0.3, 0, 0.1], [Math.sin(1.22), 0, Math.cos(1.22)]),
      probe(),
    ],
    ['a ray into the surface', INTO, hitAt([0.3, 0, -0.05], [0, 0, 1]), probe()],
    [
      'a leaf’s ray through its back meeting its front',
      INTO,
      hitAt([0.3, 0, -0.05], [0, 0, 1]),
      probe(true),
    ],
  ] as const) {
    const answer = marched(d, march, p)
    assert.deepEqual(answer, march, name)
  }
  const miss = { ...hitAt([0, 0, 0], [0, 0, 0], false), hit: false }
  assert.deepEqual(marched(LEAVING, miss), miss, 'a miss')
})

test('the march says the field’s texel at its hit and whether the hit lies in the near fade', () => {
  const at = (hitTime: number) => {
    const { spMarchRay } = shaderRun<{ spMarchRay: (...args: unknown[]) => March }>(
      program,
      ['spMarchRay'],
      {
        sp: { size: [64, 64, 16, 0] },
        gdfView: { clipmaps: 1, centerExtent: [[0, 0, 0, 1000]], texel: 0.025 },
        gdfTraceRay: () => ({ hitTime, clipmap: 0, steps: 4, expand: 0 }),
        scGlobalHit: () => ({
          radiance: [0.1, 0.1, 0.1],
          face: [0, 0, 1],
          valid: true,
          instance: 2100,
        }),
        scConeTangent: () => 0.01,
      },
    )
    return spMarchRay([0, 0, 0], [1, 0, 0], 0.0001, 3, 8, true, [0, 0])
  }
  // A texel of 25 cm (1000 × 0.025, in centimetres): a hit under 50 cm lies in the fade.
  const near = at(40)
  assert.deepEqual([near.hit, near.near, near.voxel, near.face], [true, true, 0.25, [0, 0, 1]])
  assert.ok(Math.abs(near.distance - 0.4) < 1e-9)
  assert.equal(at(60).near, false)
})

test('the scene stage answers a ray that met its own surface with what lies along it: the radiance cache’s, not black', () => {
  const far: Vec3[] = []
  const { spSceneRay } = shaderRun<{
    spSceneRay: (...args: unknown[]) => { radiance: Vec3; word: unknown }
  }>(program, ['spSceneRay'], {
    sp: { motion: [0.005, 0, 0, 0.0001], scene: [0.05, 0.01] },
    SP_FLAG_SCENE_TRACES: 1,
    spFlag: (bit: number) => bit === 1,
    spLocalReachBiased: () => 20,
    spMarchRay: () => hitAt([0.3, 0, 0.1], [0, 0, 1]),
    spFarOf: (point: Vec3) => (
      far.push(point),
      { radiance: [0.2, 0.25, 0.3], distance: 12, stored: 12 }
    ),
    spHitWord: (distance: number, moving: boolean) => [distance, moving],
    spSkyLeak: () => [0, 0, 0],
    spCrossesLeft: () => false,
  })
  const ray = spSceneRay(probe(), LEAVING, 0, [3, 4], 8, 0.5)
  assert.deepEqual(ray.radiance, [0.2, 0.25, 0.3])
  assert.equal(far.length, 1)
})
