// The shadow maps' own settings (`shadowMapOptions.ts`) at the rows of the quality levels, and what they refuse.
import test from 'node:test'
import assert from 'node:assert/strict'

import { QUALITY_LEVELS } from '../runtime/qualityLevels.ts'
import { resolveSetting, resolveSettings } from './settingRules.ts'
import { presetShadows, SHADOW_MAP_DEFAULTS } from './shadowOptions.fixture.ts'
import {
  SHADOW_GEOMETRY_LOD_BIAS_LIMIT,
  SHADOW_PRESET_LEVELS,
  SHADOW_RULES,
} from './shadowOptions.ts'

/** The reference's scalability rows of the shadow maps' settings: smooth, balanced, fine. */
const ROWS = {
  shadowMarkCoarsePagesLocal: [2, 2, 2],
  // Finer than the reference's 0 at the third level: a low sun's shadow of a ledge steps in texels (declared).
  shadowResolutionLodBiasDirectional: [0, 0, -1.5],
  shadowResolutionLodBiasDirectionalMoving: [0, 0, 0],
  // Finer than the reference's 1 and 0 from the second level: its spot shadows step in texels (declared).
  shadowResolutionLodBiasLocal: [1, -1, -1],
  shadowResolutionLodBiasLocalMoving: [2, 2, 1],
  // No ray at any level: the filtered read of the map (three.js's soft filter), where the reference's rows trace rays (declared).
  shadowRayCountDirectional: [0, 0, 0],
  shadowSamplesPerRayDirectional: [2, 2, 4],
  shadowRayCountLocal: [0, 0, 0],
  shadowSamplesPerRayLocal: [2, 2, 4],
  shadowMaxPoolPages: [512, 512, 2048],
  shadowMaxResolution: [512, 1024, 1024],
  // The first level turns every shadow off, the second keeps a middle level, the third the top.
  shadowQuality: [0, 3, 5],
} as const

test('the shadow maps’ settings take the rows of the first three quality levels, the fourth the defaults', () => {
  const levels = ['smooth', 'balanced', 'fine'] as const
  for (const field of Object.keys(SHADOW_MAP_DEFAULTS) as (keyof typeof SHADOW_MAP_DEFAULTS)[]) {
    const row = (ROWS as Record<string, readonly number[]>)[field]
    for (const [k, level] of levels.entries())
      assert.equal(
        presetShadows(level)[field],
        row ? row[k] : SHADOW_MAP_DEFAULTS[field],
        `${level} ${field}: ${row ? 'its row' : 'no level writes it'}`,
      )
  }
  assert.deepEqual(presetShadows('max'), resolveSettings(SHADOW_RULES, {}), 'max writes nothing')
})

test('the shadow maps’ settings refuse what they cannot take, in words', () => {
  const refuses = (field: keyof typeof SHADOW_MAP_DEFAULTS, value: unknown, words: RegExp) =>
    assert.throws(() => resolveSetting(SHADOW_RULES[field], value as never), words, field)
  refuses('shadowMarkCoarsePagesLocal', 3, /from 0 to 2/)
  refuses('shadowMarkCoarsePagesDirectional', 0.5, /whole/)
  refuses('shadowRayCountLocal', 17, /from 0 to 16/)
  refuses('shadowRayCountDirectional', 1.5, /whole/)
  refuses('shadowSamplesPerRayLocal', 65, /from 0 to 64/)
  refuses('shadowClipmapLastLevel', 31, /from 0 to 30/)
  refuses('shadowClipmapZRangeScale', 0, /above 0/)
  refuses('shadowClipmapMinCameraViewportWidth', 16385, /from 0 to 16384/)
  refuses('shadowClipmapMinCameraViewportWidth', 0.5, /whole/)
  refuses('shadowOrthoEstimateClipmapLevels', 1, /true or false/)
  refuses('shadowOrthoClipmapLodBias', 31, /from -30 to 30/)
  refuses('shadowOrthoClipmapLodBias', 0.5, /whole/)
  refuses('shadowOrthoProjectViewOrigin', 1, /true or false/)
  refuses('shadowOrthoRayCastViewOrigin', 1, /true or false/)
  refuses('shadowClipmapWpoDisableDistance', 1, /true or false/)
  refuses('shadowClipmapWpoDisableDistanceLodBias', 31, /from 0 to 30/)
  refuses('shadowClipmapWpoDisableDistanceInvalidateOnScaleChange', 1, /true or false/)
  refuses('shadowClipmapCullDynamicTightly', 1, /true or false/)
  refuses('shadowForceInvalidateDirectional', 1, /true or false/)
  refuses('shadowPrefilteredDistant', 1, /true or false/)
  refuses('shadowPrefilteredDistantHistoryBlendFactor', 1.5, /from 0 to 1/)
  refuses('shadowCache', 0, /true or false/)
  refuses('shadowCacheAllocateViaLru', 1, /true or false/)
  refuses('shadowCacheWpoPrimitives', 1, /true or false/)
  refuses('shadowForceInvalidateLocal', 3, /from 0 to 2/)
  refuses('shadowForceInvalidateLocal', 0.5, /whole/)
  refuses('shadowForceFullPageClears', 1, /true or false/)
  refuses('shadowCacheDebugSkipDynamicPageInvalidation', 1, /true or false/)
  refuses('shadowDynamicDeallocationMode', 3, /from 0 to 2/)
  refuses('shadowDynamicDeallocationMode', 0.5, /whole/)
  refuses('shadowMarkPixelPages', 1, /true or false/)
  refuses('shadowUseReceiverMaskDirectional', 1, /true or false/)
  refuses('shadowUseReceiverMaskLocal', 1, /true or false/)
  refuses('shadowLightActiveFrameCount', 0, /at least 1/)
  refuses('shadowMaxPoolPages', 0, /at least 1/)
  refuses('shadowDistantLightMode', 3, /from 0 to 2/)
  refuses('shadowMaxDistantUpdatePerFrame', -2, /from -1/)
  refuses('shadowMaxResolution', 0, /from 1 to 8192/)
  for (const field of ['shadowMinResolution', 'shadowTexelsPerPixelRect'] as const)
    refuses(field, -1, /at least 0/)
  for (const field of [
    'shadowDynamicResolutionTimeBudgetMs',
    'shadowDynamicResolutionLoadBudget',
    'shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional',
    'shadowDynamicResolutionMaxComputeResolutionLodBiasLocal',
  ] as const)
    refuses(field, -1, /at least 0/)
  // The map bias's history weight is the reference's free number: beyond 0 to 1 is taken as given.
  for (const weight of [-0.5, 1.5])
    assert.equal(
      resolveSetting(SHADOW_RULES.shadowDynamicResolutionPerPagedShadowBiasHistoryWeight, weight),
      weight,
    )
  refuses('shadowPointLightCubemaps', 1, /true or false/)
  refuses('shadowResolutionLodBiasLocal', 17, /from -16 to 16/)
  for (const quality of [6, -1]) refuses('shadowQuality', quality, /from 0 to 5/)
  refuses('shadowQuality', 2.5, /whole/)
  const limit = SHADOW_GEOMETRY_LOD_BIAS_LIMIT
  for (const bias of [limit + 1, -limit - 1, Infinity])
    refuses('shadowGeometryLodBias' as never, bias, new RegExp(`from -${limit} to ${limit}`))
  // The ends are taken; 17 rays, one more than a mask lane holds, is refused above; the quality's
  // (0 turns every shadow off); a bias of 20 (within its one bound, `SHADOW_GEOMETRY_LOD_BIAS_LIMIT`).
  assert.equal(resolveSetting(SHADOW_RULES.shadowRayCountLocal, 16), 16)
  assert.equal(resolveSetting(SHADOW_RULES.shadowResolutionLodBiasDirectional, -16), -16)
  assert.equal(resolveSetting(SHADOW_RULES.shadowMaxDistantUpdatePerFrame, -1), -1, 'all of them')
  assert.deepEqual(
    [0, 5].map((q) => resolveSetting(SHADOW_RULES.shadowQuality, q)),
    [0, 5],
  )
  assert.equal(resolveSetting(SHADOW_RULES.shadowGeometryLodBias, 20), 20)
})

test('the quality levels write the shadow rules’ own rows, each a shadow setting, and the top level none', () => {
  for (const level of ['smooth', 'balanced', 'fine'] as const) {
    const row = SHADOW_PRESET_LEVELS[level]
    assert.ok(
      Object.keys(row).every((f) => f in SHADOW_RULES),
      `${level}: rules only`,
    )
    // The table holds the row whole; what it adds beside it is the fog's, no shadow setting.
    const written = Object.entries(QUALITY_LEVELS.shadows[level]).filter(([f]) => f in SHADOW_RULES)
    assert.deepEqual(Object.fromEntries(written), row, level)
  }
  assert.deepEqual(QUALITY_LEVELS.shadows.max, {})
})
