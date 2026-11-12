/**
 * The unit each field of the sky module that counts in one is counted in (`SettingUnit`), part by
 * part, an object's fields by a table of their own, as Unreal's `meta=(Units=…)` beside a property:
 * published inside its property (`SKY_SCHEMA`, `withUnits`), never in the rules the parts check a
 * value by. A field absent counts in none: a factor, a share, a coefficient per kilometre or per
 * metre. Held beside the meanings: a bundle that never reads the schema drops it.
 */
import type { UnitTable } from './fieldUnits.ts'

/** The sky's units, part by part (`SKY_SCHEMA`). */
export const SKY_UNITS = {
  atmosphere: {
    planetRadius: 'kilometres',
    height: 'kilometres',
    groundHeight: 'metres',
    groundPosition: 'metres',
    rayleighScaleHeight: 'kilometres',
    mieScaleHeight: 'kilometres',
    ozoneLayer: { altitude: 'kilometres', width: 'kilometres' },
    aerialPerspectiveStartDepth: 'kilometres',
    minSunElevation: 'degrees',
  },
  sun: {
    intensity: 'lux',
    temperatureKelvin: 'kelvin',
    angle: 'degrees',
    rotation: 'degrees',
    shadowDistance: 'metres',
    distanceFieldShadowDistance: 'metres',
    shaftOcclusionDepthRange: 'metres',
    cloudShadowDepthBiasKm: 'kilometres',
    cloudShadowExtentKm: 'kilometres',
  },
  skyLight: {
    sourceCubemapAngle: 'degrees',
    skyDistanceThreshold: 'centimetres',
    cloudAmbientOcclusionExtentKm: 'kilometres',
  },
  heightFog: {
    baseHeight: 'metres',
    startDistance: 'metres',
    cutoffDistance: 'metres',
    directional: { startDistance: 'metres' },
    secondLayer: { heightShift: 'metres' },
    horizontalLimit: 'metres',
    cubemap: { turn: 'degrees', sharpFrom: 'metres', averageUntil: 'metres' },
    volumetric: { reach: 'metres', startAt: 'metres', fadeInLength: 'metres' },
  },
  clouds: {
    baseAltitudeKm: 'kilometres',
    thicknessKm: 'kilometres',
    farthestEntryKm: 'kilometres',
    nearestStartKm: 'kilometres',
    marchLengthKm: 'kilometres',
    planetRadiusKm: 'kilometres',
    shadowRayLengthKm: 'kilometres',
    hazeRayleighStartKm: 'kilometres',
    hazeRayleighFadeKm: 'kilometres',
    hazeMieStartKm: 'kilometres',
    hazeMieFadeKm: 'kilometres',
    layoutRepeatKm: 'kilometres',
  },
  backdrop: { rotation: 'degrees' },
} as const satisfies Readonly<Record<string, UnitTable>>
