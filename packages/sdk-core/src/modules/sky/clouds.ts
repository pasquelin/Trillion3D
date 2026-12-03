import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { fieldsOf, refusal } from '../../contracts/nameMatch.ts'
import {
  ANY_NUMBER as ANY,
  atLeast,
  choiceSetting as choice,
  flagSetting as flag,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  resolveSettings,
  rulesOf,
  type SettingValues,
  colourSetting as colour,
} from '../../contracts/settingRules.ts'
import { CLOUD_MATERIAL_RULES, type CloudMaterial } from './cloudMaterial.ts'
import { CM_PER_KM, type SkyQualityValues } from './quality.ts'

/**
 * The clouds part of the sky module: one layer of clouds, a shell round the planet ray marched
 * from the eye, drawn with the cloud material (`./cloudMaterial.ts`). Run-time settings, as
 * `../../contracts/settingRules.ts` says; each has the layer's default. Distances are in
 * kilometres, as written.
 */

/** The tracing distance modes, in the order the marcher is told them. */
const TRACING_MODES = ['layerEntry', 'eye'] as const

/**
 * The settings of the layer by field:
 * - `baseAltitudeKm` (5) above the ground and `thicknessKm` (10, at least 0.1): the shell;
 * - `farthestEntryKm` (350, at least 1): a ray whose layer entry is farther is not
 *   traced; `nearestStartKm` (0): the nearest it starts;
 * - `marchLengthFrom` (`'layerEntry'`) and `marchLengthKm` (50, at least 0.1):
 *   the longest path traced, from where the ray enters the layer or from the eye;
 * - `planetRadiusKm` (6360, 0.1 to 10000): the planet's, read only where no atmosphere gives one;
 * - `groundAlbedo` (0.4019778 linear grey): the ground's light the clouds bounce;
 * - `sunTintPerSample` (false): the sun's colour at each sample, not once
 *   per ray;
 * - `viewSamplesScale` (1), `reflectionSamplesScale` (1), `shadowSamplesScale` (1),
 *   `reflectionShadowSamplesScale` (1), each at least 0.05: the samples of a ray, of one in a
 *   reflection, of a shadow ray, of one in a reflection (at a scale of 1: 96, at most the quality's
 *   80, and 10, at most 24);
 * - `shadowRayLengthKm` (15, at least 0.01): how far a shadow ray goes;
 * - `opaqueBelow` (0.005, 0 to 1): a ray that lets less light through ends;
 * - `hazeRayleighStartKm`, `…RayleighFadeKm`, `…MieStartKm`, `…MieFadeKm` (0):
 *   where the air's two scatterings start to tint the cloud and over how far they come in;
 * - `nearestStartKm` is also the distance under which a pixel takes no cloud; the distances of the
 *   reprojection and the disocclusion, and the late fog, are quality settings (`./quality.ts`);
 * - `alphaHole` (false): the clouds hold their light out, drawing black and laying their coverage on the image's alpha, where the alpha holdout is in effect (`../../contracts/filmOptions.ts`); `inMainView` (true), `inSkyCapture` (true).
 */
export const CLOUD_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Altitude in kilometres of the bottom of the layer above the ground. @defaultValue 5 */
    baseAltitudeKm: number('baseAltitudeKm', 5, ANY),
    /** Thickness of the layer in kilometres, from 0.1. Takes a number of at least 0.1.
     *  @defaultValue 10 */
    thicknessKm: number('thicknessKm', 10, atLeast(0.1)),
    /** Distance in kilometres past which a ray entering the layer is not traced, from 1. Takes a
     *  number of at least 1. @defaultValue 350 */
    farthestEntryKm: number('farthestEntryKm', 350, atLeast(1)),
    /** Nearest distance in kilometres a ray starts at, at least 0; a pixel nearer takes no cloud.
     *  Takes a finite number of at least 0. @defaultValue 0 */
    nearestStartKm: nonNegative('nearestStartKm', 0),
    /** Where the longest path traced is measured from: 'layerEntry', where the ray enters the
     *  layer, or 'eye'. Takes one of 'layerEntry', 'eye'. @defaultValue "layerEntry" */
    marchLengthFrom: choice('marchLengthFrom', 'layerEntry', TRACING_MODES),
    /** Longest path in kilometres a ray is traced over, from 0.1. Takes a number of at least 0.1.
     *  @defaultValue 50 */
    marchLengthKm: number('marchLengthKm', 50, atLeast(0.1)),
    /** Radius of the planet in kilometres, 0.1 to 10000; read only where no atmosphere gives one.
     *  Takes a number from 0.1 to 10000. @defaultValue 6360 */
    planetRadiusKm: number('planetRadiusKm', 6360, [0.1, 10000]),
    /** Colour of the ground's light the clouds bounce. Takes an array of 3 finite numbers, each of
     *  at least 0. @defaultValue [0.4019778, 0.4019778, 0.4019778] */
    groundAlbedo: colour('groundAlbedo', [0.4019778, 0.4019778, 0.4019778]),
    /** Whether the sun's colour through the air is taken at each sample of a ray, not once per ray.
     *  @defaultValue false */
    sunTintPerSample: flag('sunTintPerSample', false),
    /** Factor on the samples a view ray takes (96 at 1, at most the quality cap), from 0.05. Takes
     *  a number of at least 0.05. @defaultValue 1 */
    viewSamplesScale: number('viewSamplesScale', 1, atLeast(0.05)),
    /** Factor on the samples of a ray in a reflection, from 0.05. Takes a number of at least 0.05.
     *  @defaultValue 1 */
    reflectionSamplesScale: number('reflectionSamplesScale', 1, atLeast(0.05)),
    /** Factor on the samples of a shadow ray (10 at 1, at most the quality cap), from 0.05. Takes a
     *  number of at least 0.05. @defaultValue 1 */
    shadowSamplesScale: number('shadowSamplesScale', 1, atLeast(0.05)),
    /** Factor on the samples of a shadow ray in a reflection, from 0.05. Takes a number of at least
     *  0.05. @defaultValue 1 */
    reflectionShadowSamplesScale: number('reflectionShadowSamplesScale', 1, atLeast(0.05)),
    /** How far in kilometres a shadow ray goes toward a light, from 0.01. Takes a number of at
     *  least 0.01. @defaultValue 15 */
    shadowRayLengthKm: number('shadowRayLengthKm', 15, atLeast(0.01)),
    /** Transmittance, 0 to 1, under which a ray ends: what lies behind is taken as hidden. Takes a
     *  number from 0 to 1. @defaultValue 0.005 */
    opaqueBelow: number('opaqueBelow', 0.005, [0, 1]),
    /** Distance in kilometres where the air's Rayleigh scattering starts to tint the cloud. Takes a
     *  finite number of at least 0. @defaultValue 0 */
    hazeRayleighStartKm: nonNegative('hazeRayleighStartKm', 0),
    /** Distance in kilometres over which that tint comes in. Takes a finite number of at least 0.
     *  @defaultValue 0 */
    hazeRayleighFadeKm: nonNegative('hazeRayleighFadeKm', 0),
    /** Distance in kilometres where the air's Mie scattering starts to tint the cloud. Takes a
     *  finite number of at least 0. @defaultValue 0 */
    hazeMieStartKm: nonNegative('hazeMieStartKm', 0),
    /** Distance in kilometres over which that tint comes in. Takes a finite number of at least 0.
     *  @defaultValue 0 */
    hazeMieFadeKm: nonNegative('hazeMieFadeKm', 0),
    /** Whether the clouds hold their light out: drawn black, their coverage laid on the image's
     *  alpha, where the alpha holdout is in effect. @defaultValue false */
    alphaHole: flag('alphaHole', false),
    /** Whether the clouds are drawn in the view the camera sees. @defaultValue true */
    inMainView: flag('inMainView', true),
    /** Whether the clouds are drawn in the sky light's capture. @defaultValue true */
    inSkyCapture: flag('inSkyCapture', true),
  }))()

/** The samples of a view ray and of a shadow ray at a scale of 1. */
const VIEW_SAMPLES = 96
const SHADOW_SAMPLES = 10
/** The fewest samples a ray takes, whatever its scale and the quality's maximum. */
const LEAST_SAMPLES = 2
/** The floor under a fade distance before it is inverted, in kilometres. */
const FADE_FLOOR_KM = 0.00001
/** The shortest shadow distance the marcher is given, in kilometres. */
const LEAST_SHADOW_DISTANCE_KM = 0.1

const samples = (scale: number, base: number, most: number) =>
  clampLowWins(base * scale, LEAST_SAMPLES, most)

/** The part as the marcher reads it: the settings, and what it is told of them. */
export interface CloudPart {
  readonly settings: SettingValues<typeof CLOUD_RULES>
  readonly material: CloudMaterial
  /** The quality settings the marcher is built with (`./quality.ts`). */
  readonly quality: SkyQualityValues
  readonly gpu: ReturnType<typeof gpuValues>
}

/** The settings as the marcher is given them, in the order it reads them: distances in
 *  centimetres, sample counts, the air's fades inverted; and the
 *  quality's sample rules as the marcher reads them: the fewest and the clamped count, the inverse
 *  of the distance over which the count grows, the step over empty air. */
function gpuValues(layer: SettingValues<typeof CLOUD_RULES>, quality: SkyQualityValues) {
  return {
    farthestEntryCm: Math.max(0, CM_PER_KM * layer.farthestEntryKm),
    nearestStartCm: Math.max(0, CM_PER_KM * layer.nearestStartKm),
    nearestStartKm: Math.max(0, layer.nearestStartKm),
    marchLengthCm: Math.max(0, CM_PER_KM * layer.marchLengthKm),
    marchLengthFrom: TRACING_MODES.indexOf(layer.marchLengthFrom),
    viewSamplesMost: samples(layer.viewSamplesScale, VIEW_SAMPLES, quality.cloudViewSamplesMax),
    shadowSamplesMost: samples(
      layer.shadowSamplesScale,
      SHADOW_SAMPLES,
      quality.cloudShadowSamplesMax,
    ),
    shadowRayLengthCm: CM_PER_KM * Math.max(LEAST_SHADOW_DISTANCE_KM, layer.shadowRayLengthKm),
    reflectionSamplesMost: samples(
      layer.reflectionSamplesScale,
      VIEW_SAMPLES,
      quality.cloudReflectionSamplesMax,
    ),
    reflectionShadowSamplesMost: samples(
      layer.reflectionShadowSamplesScale,
      SHADOW_SAMPLES,
      quality.cloudReflectionShadowSamplesMax,
    ),
    samplesMin: Math.max(0, quality.cloudSamplesMin),
    samplesClamp: Math.max(0, quality.cloudSamplesClamp),
    samplesDistanceInverse: 1 / Math.max(1, CM_PER_KM * quality.cloudDistanceToMaxSamplesKm),
    stepOnEmpty: Math.max(quality.cloudStepOnEmpty, 1),
    hazeRayleighFadeInverse: 1 / Math.max(layer.hazeRayleighFadeKm, FADE_FLOOR_KM),
    hazeMieFadeInverse: 1 / Math.max(layer.hazeMieFadeKm, FADE_FLOOR_KM),
  }
}

/** Whether the clouds ask the air for its Mie scattering and its Rayleigh scattering apart: either
 *  one starts on the cloud past 0 kilometres. */
export const cloudSeparatesAir = (layer: SettingValues<typeof CLOUD_RULES>) =>
  layer.hazeRayleighStartKm > 0 || layer.hazeMieStartKm > 0

/**
 * The one reading of the part's merged fields: the layer's and the material's settings, each its
 * default when the fields hold none, and what the marcher is told of them with the sky's `quality`
 * settings (`./quality.ts`).
 * @throws TypeError naming a field the part does not have, or a value a field does not take.
 */
export function resolveCloudPart(
  fields: Readonly<Record<string, unknown>>,
  quality: SkyQualityValues,
): CloudPart {
  const names = [...Object.keys(CLOUD_RULES), ...Object.keys(CLOUD_MATERIAL_RULES)]
  const held = fieldsOf(fields, names, 'the clouds part', refusal('clouds'))
  const settings = resolveSettings(CLOUD_RULES, held)
  return {
    settings,
    material: resolveSettings(CLOUD_MATERIAL_RULES, held),
    quality,
    gpu: gpuValues(settings, quality),
  }
}

/** The part under other quality settings: the same layer and material, the marcher's values worked
 *  out again from `quality` (what the frame does where a quality setting moves). */
export const cloudPartAt = (part: CloudPart, quality: SkyQualityValues): CloudPart => ({
  ...part,
  quality,
  gpu: gpuValues(part.settings, quality),
})
