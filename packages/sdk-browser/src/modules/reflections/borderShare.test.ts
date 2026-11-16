// Near the screen's border the lit image holds a share of a scene hit's light, its vignette (`reflectionLitHolds`), run in JavaScript by
// `shaderRun`: the hit's light blends the two by it (`reflectionSeenFrom`) — the cache's fogged along the ray, the lit image as the
// screen fogged it —, and a ray the screen met there keeps the screen's share for the stage's end to blend in (`reflectionMetAnswer`,
// `reflectionMetBlend`): never a coin toss between the two, which left a field of dots in the band the vignette fades (#1598).
// Mutant: `if(weight<noise){return none;}` back in `reflectionLitHolds` (`litHolds.test.ts`, red), or `mix` by `held.w` taken as a
// choice past a half in `reflectionSeenFrom`, red here.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { Vec3 } from '../../../../math/src/vector/vectorTuple.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { reflectionRayLightWgsl } from '../../lighting/reflections/rayLightWgsl.ts'
import { reflectionStagesWgsl } from '../../lighting/reflections/wgsl.ts'
import { reflectionSceneTraceWgsl } from './sceneTrace.ts'
import { sceneStage } from './sceneTrace.fixture.ts'
import { origin, ahead } from '../../lighting/reflections/rayPoints.fixture.ts'

const near = (a: number[], b: number[], what: string) =>
  assert.ok(
    a.every((v, k) => Math.abs(v - b[k]!) < 1e-6),
    `${what}: ${a} against ${b}`,
  )

test('a scene hit’s light is the cache’s, fogged along the ray, and the lit image, as the screen fogged it, blended by the lit image’s share', () => {
  const run = shaderRun<{
    reflectionSeenFrom: (radiance: Vec3, held: number[], at: Vec3, N: Vec3) => Vec3
  }>(wgslModule(reflectionRayLightWgsl(1)), ['reflectionSeenFrom'], {
    reflectionOrigin: [0, 0, 0],
    reflectionSkylightLeak: () => [0, 0, 0],
    // The fog halves what it is laid over: the cache's light, never the lit image's again.
    reflectionFogged: (rgb: Vec3) => rgb.map((v) => v / 2),
    reflectionClampRay: (c: Vec3) => c,
  })
  const seen = (s: number) => run.reflectionSeenFrom([1, 1, 1], [3, 3, 3, s], [1, 0, 0], [0, 1, 0])
  near(seen(0), [0.5, 0.5, 0.5], 'the cache’s alone')
  near(seen(1), [3, 3, 3], 'the lit image’s alone')
  near(seen(0.25), [1.125, 1.125, 1.125], 'a quarter of the lit image')
  near(seen(0.75), [2.375, 2.375, 2.375], 'three quarters')
})

test('a ray the screen met near its border keeps the screen’s share for the stage’s end, the march’s answer standing meanwhile; one it holds whole is the screen’s', () => {
  const stage = (litHolds: number[]) => sceneStage({ met: true, litHolds, hit: 60 })
  const at = (litHolds: number[]) => stage(litHolds)(origin, ahead, [0, 0], 10)
  const shared = at([0.2, 0.4, 0.6, 0.25])
  assert.deepEqual([shared.answer.color, shared.answer.distance], [[1, 0.5, 0.25], 60])
  assert.deepEqual(shared.metShare, [0.2, 0.4, 0.6, 0.25])
  const whole = at([0.2, 0.4, 0.6, 1])
  assert.deepEqual([whole.answer.color, whole.answer.distance], [[0.2, 0.4, 0.6], 10])
  assert.deepEqual(whole.metShare, [0, 0, 0, 0])
})

test('the stage’s end blends in the screen’s share: its light by it, a hit, at the screen’s point where it answers the more of the ray or the stage met nothing', () => {
  type End = { radiance: Vec3; hit: boolean; distance: number }
  const { reflectionMetBlend } = shaderRun<{
    reflectionMetBlend: (ended: End, share: number, light: Vec3, at: number) => End
  }>(
    wgslModule(reflectionStagesWgsl(1, reflectionSceneTraceWgsl(WORD_LIGHT_FORMAT, false))),
    ['reflectionMetBlend'],
    {},
  )
  const wall: End = { radiance: [1, 1, 1], hit: true, distance: 60 }
  const sky: End = { radiance: [0, 0, 2], hit: false, distance: 200 }
  assert.deepEqual(reflectionMetBlend(wall, 0, [3, 3, 3], 10), wall, 'no share: the end as it is')
  const quarter = reflectionMetBlend(wall, 0.25, [3, 3, 3], 10)
  near(quarter.radiance, [1.5, 1.5, 1.5], 'a quarter of the screen’s')
  assert.deepEqual([quarter.hit, quarter.distance], [true, 60], 'the wall answers the more of it')
  assert.deepEqual(reflectionMetBlend(wall, 0.75, [3, 3, 3], 10).distance, 10)
  const open = reflectionMetBlend(sky, 0.25, [3, 3, 3], 10)
  near(open.radiance, [0.75, 0.75, 2.25], 'the sky beside the screen’s')
  assert.deepEqual([open.hit, open.distance], [true, 10])
})
