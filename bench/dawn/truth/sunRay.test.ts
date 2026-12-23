// What the truth's rays of a sun meet at the length and the samples they are given (`settings.ts`), the engine's march run in
// JavaScript: a sun's ray crosses the map by the sun's radius alone, so no gap between two samples loses a thin wire.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../packages/sdk-browser/src/materials/texture/shaderRun.fixture.ts'
import { wgslSource } from '../../../packages/math/src/wgsl/source.fixture.ts'
import { pagedShadowSunsProjectionWgsl } from '../../../packages/sdk-browser/src/modules/shadows/kit.fixture.ts'
import { pagedShadowLayout } from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/layout.ts'
import { TRUTH_SETTINGS } from './settings.ts'

const { shadowMarchRayLengthScaleDirectional: SCALE, shadowSamplesPerRayDirectional: STEPS } =
  TRUTH_SETTINGS.maxima.shadows
/** The tangent of a sun's angular radius, a quarter of a degree, and the eye's distance, in metres. */
const TANGENT = 0.0047
const EYE = 8
const LAYOUT = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })
const CODE = `${wgslSource(pagedShadowSunsProjectionWgsl(LAYOUT, 'gbuffer'))}
fn marched(steps:i32,jitter:f32)->bool{
 var ray:PagedShadowRay;
 var hit=0.0;
 return pagedShadowMarch(&ray,steps,jitter,&hit);
}`

/** The ray of the image: where it starts across the wire, how far it leans, and what the map holds under it. */
const ray = { from: 0, lean: 0, wire: 0, width: 0 }
const { marched } = shaderRun<{ marched: (steps: number, jitter: number) => boolean }>(
  CODE,
  ['marched'],
  {
    pagedShadowRayStep: (_: unknown, time: number) => {
      const height = time * SCALE * EYE
      const across = ray.from + height * ray.lean
      return {
        valid: true,
        marchRayDepth: height,
        storedDepth: Math.abs(across) < ray.width / 2 ? ray.wire : 0,
        slopeCap: 0.05,
        restartSlope: false,
      }
    },
  },
)

test('the truth’s sun loses no light and no shadow of a thin wire, from a contact to the farthest occluder its rays reach', () => {
  // The wire's height and its width, in metres.
  for (const [wire, width] of [
    [0.02, 0.002],
    [0.5, 0.01],
    [21, 0.05],
    [40, 0.05],
  ] as const) {
    const reach = width / 2 + wire * TANGENT * 1.2
    let [met, asked] = [0, 0]
    for (let i = 0; i < 4000; i++) {
      const unit = (step: number) => (i * step) % 1
      const across = (at: number) => (at * 2 - 1) * TANGENT
      Object.assign(ray, {
        wire,
        width,
        from: (unit(0.6180339887) * 2 - 1) * reach,
        lean: across(unit(0.7548776662)),
      })
      met += marched(STEPS, unit(0.5698402911)) ? 1 : 0
      asked += Math.abs(ray.from + wire * ray.lean) < width / 2 ? 1 : 0
    }
    assert.ok(
      Math.abs(met / asked - 1) < 0.05,
      `${width} m wide at ${wire} m: ${met} of ${asked} rays`,
    )
  }
})
