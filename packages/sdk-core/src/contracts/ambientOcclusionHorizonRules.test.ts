// The ambient occlusion's horizon search, its fade and its ray-traced form.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AMBIENT_OCCLUSION_RULES,
  ambientOcclusionMode,
  resolveAmbientOcclusion,
} from './ambientOcclusionOptions.ts'
import { resolveSetting, resolveSettings } from './settingRules.ts'

test('the horizon search reads its filter, its thickness, its directions and its radius as the reference does', () => {
  const horizon = (
    options: Parameters<typeof resolveSettings<typeof AMBIENT_OCCLUSION_RULES>>[1],
  ) => resolveAmbientOcclusion(resolveSettings(AMBIENT_OCCLUSION_RULES, options))
  const normal = horizon({ ambientOcclusionMethod: 'horizon' })
  assert.equal(normal.method, 'horizon')
  assert.equal(horizon({}).method, 'disc', 'the default method is the disc search')
  // The thickness is the share `1 − b²` of the horizon a lower sample leaves, held from 0 to 0.99.
  assert.deepEqual(
    [0, 0.5, 1, 3].map((b) => horizon({ ambientOcclusionHorizonThickness: b }).horizon.thickness),
    [0.99, 0.75, 0, 0],
  )
  // The filter's reach: a width of 3 and of 4 as written, any other number the 5 × 5 (a number out of 3 to 5 is no refusal).
  assert.deepEqual(
    [3, 4, 5, 6, 0, 3.5].map((width) => {
      const { filterFirst, filterLast } = horizon({
        ambientOcclusionHorizonFilterWidth: width,
      }).horizon
      return [filterFirst, filterLast]
    }),
    [
      [-1, 1],
      [-1, 2],
      [-2, 2],
      [-2, 2],
      [-2, 2],
      [-2, 2],
    ],
  )
  // The radius is read from 0 (a search that reaches nowhere), the thickness is any number: it is squared.
  const flat = horizon({ ambientOcclusionHorizonRadius: 0, ambientOcclusionHorizonThickness: -2 })
  assert.deepEqual([flat.horizon.radiusCm, flat.horizon.thickness], [0, 0])
  assert.throws(
    () => resolveSetting(AMBIENT_OCCLUSION_RULES.ambientOcclusionHorizonRadius, -1),
    /must be/,
  )
  // The radius is its own, in centimetres, whatever the disc search's is; the half-size search reduces by two.
  const own = horizon({
    ambientOcclusionHorizonRadius: 3,
    ambientOcclusionRadius: 1,
    ambientOcclusionHorizonDownsample: true,
  })
  assert.deepEqual([own.horizon.radiusCm, own.radiusCm, own.horizon.downscale], [300, 100, 2])
  assert.deepEqual(
    [normal.horizon.angles, normal.horizon.temporal, normal.horizon.spatial, normal.horizon.blend],
    [2, true, true, 0.1],
  )
})

test('the fade is resolved once for both methods: its distance, and the multiplier and the addend of the depth', () => {
  const fade = (options: object) => {
    const { fadeDistanceCm, fadeMultiplier, fadeAddend } = resolveAmbientOcclusion(
      resolveSettings(AMBIENT_OCCLUSION_RULES, options),
    )
    return [fadeDistanceCm, fadeMultiplier, fadeAddend]
  }
  // 80 m over the last 50 m, in centimetres: nothing before 30 m, all of it at 80 m.
  assert.deepEqual(fade({}), [8000, 1 / 5000, -0.6])
  // The fade radius is held to a centimetre.
  assert.deepEqual(fade({ ambientOcclusionFadeRadius: 0 }), [8000, 1, -7999])
})

test('the ray-traced occlusion is wanted where allowed, on and of an intensity, and replaces the search whatever its switch', () => {
  const settings = (
    options: Parameters<typeof resolveSettings<typeof AMBIENT_OCCLUSION_RULES>>[1],
  ) => resolveAmbientOcclusion(resolveSettings(AMBIENT_OCCLUSION_RULES, options))
  assert.equal(settings({}).rayTraced.wanted, false)
  // 'auto' follows the post-process switch, 'on' and 'off' decide, the intensity 0 and the scalability switch cancel it.
  assert.equal(settings({ rayTracedAmbientOcclusionEnabled: true }).rayTraced.wanted, true)
  assert.equal(settings({ rayTracedAmbientOcclusion: 'on' }).rayTraced.wanted, true)
  assert.equal(
    settings({ rayTracedAmbientOcclusion: 'off', rayTracedAmbientOcclusionEnabled: true }).rayTraced
      .wanted,
    false,
  )
  assert.equal(
    settings({ rayTracedAmbientOcclusion: 'on', rayTracedAmbientOcclusionIntensity: 0 }).rayTraced
      .wanted,
    false,
  )
  assert.equal(
    settings({ rayTracedAmbientOcclusion: 'on', rayTracedAmbientOcclusionAllowed: false }).rayTraced
      .wanted,
    false,
  )
  // The console variable's rays win over the volume's where it is not -1, even at 0.
  assert.equal(
    settings({ rayTracedAmbientOcclusionPostProcessSamplesPerPixel: 4 }).rayTraced.samples,
    4,
  )
  assert.equal(
    settings({
      rayTracedAmbientOcclusionPostProcessSamplesPerPixel: 4,
      rayTracedAmbientOcclusionSamplesPerPixel: 0,
    }).rayTraced.samples,
    0,
  )
  // It is drawn for the scene with the search switched off, and with the bounce on it is not drawn.
  const rayTraced = settings({ rayTracedAmbientOcclusion: 'on', ambientOcclusion: false })
  assert.equal(ambientOcclusionMode(rayTraced, { bounce: false, shortRange: true }), 'scene')
  assert.equal(ambientOcclusionMode(rayTraced, { bounce: true, shortRange: false }), 'none')
})
