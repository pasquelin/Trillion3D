// The reflections' hit shading settings (`hitShadingOptions.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HIT_SHADING_RULES,
  hitShadingOf,
  hitShadingProbesRun,
  type HitShadingValues,
} from './hitShadingOptions.ts'

const defaults = () =>
  Object.fromEntries(
    Object.values(HIT_SHADING_RULES).map((rule) => [rule.field, rule.default]),
  ) as unknown as HitShadingValues

test('the defaults are the reference ones: off, soft shadows, sky light for standalone reflections only', () => {
  const hit = hitShadingOf(defaults())
  assert.equal(hit.on, false)
  assert.equal(hit.forced, false)
  assert.equal(hit.bucket, true)
  assert.equal(hit.direct, true)
  assert.equal(hit.shadowMode, 2)
  assert.equal(hit.skylight, false)
  assert.equal(hit.translucencyMode, 1)
})

test('the setting turns the pass on, a lighting mode forces every hit, the scalability switch forbids both', () => {
  const v = { ...defaults(), reflectionHardwareRayTracingHitShading: true }
  assert.deepEqual([hitShadingOf(v).on, hitShadingOf(v).forced], [true, false])
  const forced = { ...defaults(), hardwareRayTracingLightingMode: 'hitShading' as const }
  assert.deepEqual([hitShadingOf(forced).on, hitShadingOf(forced).forced], [true, true])
  const barred = { ...v, ...forced, hardwareRayTracingHitShadingAllowed: false }
  assert.deepEqual([hitShadingOf(barred).on, hitShadingOf(barred).forced], [false, false])
})

test('the reflection bounces default to one, a single ray with no mirror seen in a mirror, and are bounded by 64', () => {
  assert.equal(hitShadingOf(defaults()).bounces, 1)
  assert.equal(hitShadingOf({ ...defaults(), reflectionMaxBounces: 5 }).bounces, 5)
  assert.deepEqual(HIT_SHADING_RULES.reflectionMaxBounces.range, [1, 64])
})

test('the refraction events default to none, need the project switch, and size the path in vertices', () => {
  const none = hitShadingOf(defaults())
  assert.deepEqual([none.refractions, none.vertices], [0, 1])
  const traced = { ...defaults(), reflectionMaxBounces: 3, reflectionMaxRefractionBounces: 2 }
  assert.deepEqual([hitShadingOf(traced).refractions, hitShadingOf(traced).vertices], [2, 9])
  const barred = { ...traced, reflectionRayTracedTranslucentRefractions: false }
  assert.deepEqual([hitShadingOf(barred).refractions, hitShadingOf(barred).vertices], [0, 3])
  assert.deepEqual(HIT_SHADING_RULES.reflectionMaxRefractionBounces.range, [0, 63])
  assert.equal(HIT_SHADING_RULES.reflectionRayTracedTranslucentRefractions.default, true)
})

test('the view probes and the probe cache light their hits only in the mode that is hit shading, not the reflections-only one, and only where it is allowed', () => {
  assert.equal(hitShadingOf(defaults()).probes, false)
  const lit = { ...defaults(), hardwareRayTracingLightingMode: 'hitShading' as const }
  assert.equal(hitShadingOf(lit).probes, true)
  const reflectionsOnly = {
    ...defaults(),
    hardwareRayTracingLightingMode: 'hitShadingForReflections' as const,
  }
  assert.deepEqual(
    [hitShadingOf(reflectionsOnly).forced, hitShadingOf(reflectionsOnly).probes],
    [true, false],
  )
  assert.equal(hitShadingOf({ ...lit, hardwareRayTracingHitShadingAllowed: false }).probes, false)
  // With neither the direct lighting nor the sky light the hit's own light is read as it stands: no pass runs.
  assert.equal(hitShadingProbesRun(hitShadingOf(lit)), true)
  const bare = { ...lit, hardwareRayTracingHitShadingDirectLighting: false }
  assert.equal(hitShadingProbesRun(hitShadingOf(bare)), false)
  assert.equal(
    hitShadingProbesRun(hitShadingOf({ ...bare, hardwareRayTracingHitShadingSkylight: 'on' })),
    true,
  )
})

test('the light grid defaults are the reference ones: 256 cells a side, 128 lights a cell, the automatic axis', () => {
  const { lightGrid } = hitShadingOf(defaults())
  assert.deepEqual(lightGrid, { resolution: 256, maxCount: 128, axis: 3 })
  assert.equal(hitShadingOf({ ...defaults(), rayTracingLightGridAxis: 2 }).lightGrid.axis, 2)
  assert.deepEqual(HIT_SHADING_RULES.rayTracingLightGridResolution.range, [1, 2048])
})
