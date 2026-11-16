// The surface atlas's settings at a level of the global illumination (`levelSettings.ts`): the rows of the reference's scalability levels over
// the settings' defaults, which a setting a host names overrides.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  VIEW_PROBE_LEVELS,
  VIEW_PROBE_PRESET_LEVELS,
  SURFACE_ATLAS_LEVEL_ROWS,
} from '../../bounce/viewProbeLevels.ts'
import {
  resolveSettings,
  settingFits,
  settingsRecord,
  trackSettings,
  type SettingRule,
} from '../../contracts/settingRules.ts'
import { dictionaries } from '../../../../math/src/fastProperties.fixture.ts'
import {
  SURFACE_ATLAS_RULES,
  type SurfaceAtlasSettings,
} from '../../contracts/surfaceAtlasOptions.ts'
import { resolveSurfaceAtlasSettings } from './levelSettings.ts'

const at = (level: (typeof VIEW_PROBE_LEVELS)[number], options = {}) =>
  resolveSurfaceAtlasSettings(options, level, {} as SurfaceAtlasSettings)

test('the defaults are the reference’s highest levels’ row: the ultra and cinematic levels hold no row of their own', () => {
  const defaults = resolveSettings(SURFACE_ATLAS_RULES, {})
  assert.deepEqual(at('ultra'), defaults)
  assert.deepEqual(at('cinematic'), defaults)
  assert.deepEqual(at('off'), defaults)
  assert.deepEqual(
    [
      defaults.surfaceAtlasAtlasSize,
      defaults.surfaceAtlasImprintMinResolution,
      defaults.surfaceAtlasDirectLightingMaxLightsPerTile,
      defaults.surfaceAtlasDirectLightingUpdateFactor,
      defaults.surfaceAtlasRadiosityUpdateFactor,
      defaults.surfaceAtlasRadiosityProbeSpacing,
      defaults.surfaceAtlasRadiosityHemisphereProbeResolution,
    ],
    [4096, 2, 8, 32, 64, 4, 4],
  )
})

test('the rays through the scene’s triangles: radiosity traced off at every level (the field’s march, a walk in compute costing many times it), its biases and the self-intersection avoidance the reference’s', () => {
  const defaults = resolveSettings(SURFACE_ATLAS_RULES, {})
  const traced = {
    surfaceAtlasRadiosityHardwareRayTracing: false,
    surfaceAtlasRadiosityHardwareRayTracingBias: 0.1,
    surfaceAtlasRadiosityHardwareRayTracingNormalBias: 0.1,
    surfaceAtlasHardwareRayTracingAvoidSelfIntersections: 3,
    surfaceAtlasHardwareRayTracingSkipBackFaceHitDistance: 5,
    surfaceAtlasHardwareRayTracingSkipTwoSidedHitDistance: 1,
    surfaceAtlasHardwareRayTracingMeshSectionVisibilityTest: true,
    surfaceAtlasHardwareRayTracingMinTraceDistanceToSampleSurfaceAtlas: 10,
    surfaceAtlasHardwareRayTracingSurfaceAtlasSamplingDepthBias: 10,
  }
  for (const [field, value] of Object.entries(traced)) {
    for (const level of VIEW_PROBE_LEVELS)
      assert.equal(at(level)[field as keyof SurfaceAtlasSettings], value, `${field} at ${level}`)
    assert.equal(defaults[field as keyof SurfaceAtlasSettings], value, field)
  }
  // The avoidance mode is a whole number from 0 to 3.
  const rule =
    SURFACE_ATLAS_RULES.surfaceAtlasHardwareRayTracingAvoidSelfIntersections as SettingRule
  assert.equal(settingFits(rule, 3), true)
  assert.equal(settingFits(rule, 4), false)
  assert.equal(settingFits(rule, 1.5), false)
  assert.equal(settingFits(rule, -1), false)
})

test('the culling of the placements the rays can meet is the reference’s: mode 3, 300 m, 1 degree, the least draw distance and the box distance on, the sky excluded, and no level changes it', () => {
  const culling = {
    rayTracingCulling: 3,
    rayTracingCullingRadius: 30000,
    rayTracingCullingAngle: 1,
    rayTracingCullingUseMinDrawDistance: true,
    rayTracingCullingUseDistanceToBox: true,
    rayTracingExcludeSky: true,
  }
  for (const [field, value] of Object.entries(culling)) {
    for (const level of VIEW_PROBE_LEVELS)
      assert.equal(at(level)[field as keyof SurfaceAtlasSettings], value, `${field} at ${level}`)
  }
  // The mode is a whole number from 0 to 3.
  const mode = SURFACE_ATLAS_RULES.rayTracingCulling as SettingRule
  assert.deepEqual(
    [0, 3].map((v) => settingFits(mode, v)),
    [true, true],
  )
  assert.deepEqual(
    [4, -1, 1.5].map((v) => settingFits(mode, v)),
    [false, false, false],
  )
})

test('the high level holds the reference’s row of the atlas, the imprints, the lights and the radiosity, and the balanced preset the medium one over it', () => {
  const high = at('high')
  assert.deepEqual(
    [
      high.surfaceAtlasAtlasSize,
      high.surfaceAtlasImprintMinResolution,
      high.surfaceAtlasImprintMaxResolution,
      high.surfaceAtlasDirectLightingMaxLightsPerTile,
      high.surfaceAtlasDirectLightingUpdateFactor,
      high.surfaceAtlasRadiosityUpdateFactor,
      high.surfaceAtlasRadiosityProbeSpacing,
      high.surfaceAtlasRadiosityHemisphereProbeResolution,
    ],
    [3584, 4, 512, 4, 64, 128, 8, 3],
  )
  const medium = at(
    'high',
    Object.fromEntries(
      Object.entries(VIEW_PROBE_PRESET_LEVELS.balanced).filter(([name]) =>
        name.startsWith('surfaceAtlas'),
      ),
    ),
  )
  assert.deepEqual(
    [
      medium.surfaceAtlasAtlasSize,
      medium.surfaceAtlasImprintTexelDensityScale,
      medium.surfaceAtlasImprintMaxResolution,
      medium.surfaceAtlasDirectLightingUpdateFactor,
      medium.surfaceAtlasRadiosityHemisphereProbeResolution,
    ],
    [2048, 50, 256, 128, 3],
  )
})

test('a setting a host names keeps its value over the level’s row, the others follow the row', () => {
  const named = at('high', { surfaceAtlasAtlasSize: 1024, surfaceAtlasRadiosityProbeSpacing: 2 })
  assert.deepEqual(
    [named.surfaceAtlasAtlasSize, named.surfaceAtlasRadiosityProbeSpacing],
    [1024, 2],
  )
  assert.equal(named.surfaceAtlasDirectLightingUpdateFactor, 64)
  // A setting left out as null is not named.
  assert.equal(at('high', { surfaceAtlasAtlasSize: null }).surfaceAtlasAtlasSize, 3584)
})

test('every row names settings of the cache and takes values they take', () => {
  const rules = new Map<string, SettingRule>(
    Object.values(SURFACE_ATLAS_RULES).map((rule) => [rule.field, rule]),
  )
  for (const level of VIEW_PROBE_LEVELS)
    for (const [field, value] of Object.entries(SURFACE_ATLAS_LEVEL_ROWS[level])) {
      const rule = rules.get(field)
      assert.ok(rule, `${level}: ${field} is a setting of the surface atlas`)
      assert.ok(settingFits(rule, value), `${level}: ${field} takes ${String(value)}`)
    }
})

test('a big change of the lighting is followed at once by default, at every level, as the setting says', () => {
  for (const level of VIEW_PROBE_LEVELS) {
    assert.equal(at(level).surfaceAtlasPropagateGlobalLightingChange, true, level)
    assert.equal(
      at(level, { surfaceAtlasPropagateGlobalLightingChange: false })
        .surfaceAtlasPropagateGlobalLightingChange,
      false,
      level,
    )
  }
})

test('a tracked context is read once a write at one level, whole again at another', () => {
  const held: Record<string, unknown> = {}
  let reads = 0
  const options = trackSettings(
    new Proxy(held, { get: (target, key) => (reads++, Reflect.get(target, key)) }),
  )
  const into = settingsRecord(SURFACE_ATLAS_RULES)
  resolveSurfaceAtlasSettings(options, 'high', into)
  assert.equal(into.surfaceAtlasAtlasSize, 3584, 'the high row')
  const first = reads
  resolveSurfaceAtlasSettings(options, 'high', into)
  assert.ok(
    reads - first < 20,
    `the same level, no write: the row's fields alone (${reads - first})`,
  )
  resolveSurfaceAtlasSettings(options, 'ultra', into)
  assert.deepEqual(into, resolveSettings(SURFACE_ATLAS_RULES, {}), 'another level: the row gone')
  assert.deepEqual(dictionaries({ into }), [])
})
