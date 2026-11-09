// The shadow settings read by their rules: the sun's distance, its far-shadow edge and distance-field
// cascade follow the light's own settings, the view's and the quality levels; the shadow maps' own
// (`shadowMapOptions.ts`: clipmap levels, coarse pages, resolution biases, a trace's
// rays and steps, the page pool) take the numbers of the reference's scalability rows.
import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveSetting, resolveSettings } from './settingRules.ts'
import {
  LIGHT_SHADOW_RULES,
  resolveLightShadow,
  SHADOW_DISTANCE_DEFAULT,
  type LightShadowOptions,
} from './lightShadowOptions.ts'
import {
  CAPSULE_SHADOW_DEFAULTS,
  CONTACT_SHADOW_DEFAULTS,
  RAY_TRACED_SHADOW_DEFAULTS,
  RAY_TRACED_SKY_LIGHT_DEFAULTS,
  SHADOW_MAP_DEFAULTS,
  SUN_SHADOW_DEFAULTS,
} from './shadowOptions.fixture.ts'
import { readShadowSetting, SHADOW_RULES } from './shadowOptions.ts'

test('the shadow settings read by their rules, a light’s own beside them', () => {
  assert.deepEqual(resolveSettings(SHADOW_RULES, {}), {
    ...{ shadowDistanceScale: 1, farShadowCulling: true },
    ...{ shadowNearLevels: 10, shadowOverlapScale: 1, shadowFarField: true },
    ...{ shadowMultipassViews: true, ...SUN_SHADOW_DEFAULTS, ...SHADOW_MAP_DEFAULTS },
    ...CONTACT_SHADOW_DEFAULTS,
    ...CAPSULE_SHADOW_DEFAULTS,
    ...RAY_TRACED_SHADOW_DEFAULTS,
    ...RAY_TRACED_SKY_LIGHT_DEFAULTS,
    ...{
      shadowGeometryLodBias: 0.5,
      shadowOcclusionCulling: true,
      shadowOcclusionFullUpdate: false,
      shadowDynamicHzb: false,
    },
  })
  assert.deepEqual(resolveLightShadow({}), {
    ...{ shadowDistance: 400, shadowCascades: 4, shadowCascadeExponent: 3 },
    ...{ shadowCascadeTransition: 0.1 },
    ...{ distanceFieldShadows: true, distanceFieldShadowDistance: 512 },
    ...{
      distanceFieldShadowTraceDistance: 100,
      distanceFieldShadowRayStartOffsetDepthScale: 0.003,
    },
    shadowDistanceFadeoutFraction: 0.1,
  })
  assert.equal(SHADOW_DISTANCE_DEFAULT, 400)
  assert.equal(resolveSetting(SHADOW_RULES.shadowDistanceScale, 2), 2)
  assert.throws(() => resolveSetting(SHADOW_RULES.shadowDistanceScale, 2.1), /from 0 to 2/)
  assert.throws(() => resolveSetting(SHADOW_RULES.shadowDistanceScale, -0.1), /from 0 to 2/)
  assert.throws(() => resolveSetting(SHADOW_RULES.farShadowCulling, 1 as never), /true or false/)
  const passes = SHADOW_RULES.shadowMultipassViews // a switch, on by default, and nothing else
  assert.throws(() => resolveSetting(passes, 0 as never), /true or false/)
  assert.throws(() => resolveSetting(SHADOW_RULES.shadowNearLevels, 11), /from 0 to 10/)
  assert.throws(() => resolveSetting(SHADOW_RULES.shadowNearLevels, 1.5), /whole/)
  assert.throws(() => resolveSetting(SHADOW_RULES.shadowOverlapScale, 2.1), /from 0 to 2/)
  const refuses = (field: keyof typeof SUN_SHADOW_DEFAULTS, value: unknown, words: RegExp) =>
    assert.throws(() => resolveSetting(SHADOW_RULES[field], value as never), words, field)
  refuses('distanceFieldDistanceScale', 0, /from 0.0001 to 10000/)
  refuses('distanceFieldShadowQuality', 4, /from 0 to 3/)
  refuses('distanceFieldShadowTileSize', 0, /above 0/)
  refuses('distanceFieldFarTransitionScale', 1.5, /from 0 to 1/)
  assert.throws(
    () => resolveLightShadow({ distanceFieldShadowTraceDistance: 0 }),
    /above 0/,
    'distanceFieldShadowTraceDistance',
  )
  refuses('distanceFieldShadowFullResolution', 'yes', /true or false/)
  refuses('distanceFieldShadowObjectsPerTile', 0, /at least 1/)
  refuses('distanceFieldShadowCompactTiles', 'yes', /true or false/)
  refuses('distanceFieldShadowSnapResolution', 31, /from 32 to/)
  refuses('distanceFieldShadowSnapResolution', 64.5, /whole/)
  // A light's own: a distance takes true, false and metres; the rest what its rule says.
  const light = (options: LightShadowOptions) => resolveLightShadow(options)
  assert.deepEqual(
    [true, false, 0, 90.5].map((value) => light({ shadowDistance: value }).shadowDistance),
    [400, 0, 0, 90.5],
  )
  assert.equal(light({ distanceFieldShadowDistance: false }).distanceFieldShadowDistance, 0)
  for (const bad of [-1, NaN, Infinity, '400', {}])
    assert.throws(() => light({ shadowDistance: bad as never }), /shadowDistance: must be a finite/)
  assert.throws(() => light({ shadowCascades: 1.5 }), /shadowCascades: must be a whole number/)
  assert.throws(() => light({ shadowCascadeExponent: 0.5 }), /at least 1/)
  assert.throws(() => light({ shadowCascadeTransition: 1.5 }), /from 0 to 1/)
  assert.throws(() => resolveLightShadow({ shadowDistanse: 1 }), /no field shadowDistanse/)
  assert.equal(LIGHT_SHADOW_RULES.shadowDistance.distance, true)
})

test('a runtime’s context reads a shadow setting through the contract’s one reader', () => {
  assert.equal(readShadowSetting({ context: {} }, 'shadowNearLevels'), 10)
  assert.equal(readShadowSetting({ context: { shadowNearLevels: 3 } }, 'shadowNearLevels'), 3)
  assert.equal(readShadowSetting({ context: { shadowQuality: null } }, 'shadowQuality'), 5)
})
