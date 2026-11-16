import {
  flagSetting as flag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  countSetting as count,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/**
 * The distance-field sky occlusion of a view (`packages/sdk-browser/src/lighting/distanceField/ao/`): how much of
 * the sky each pixel's surface sees, found by tracing nine cones over its hemisphere against the global distance
 * field (`./globalDistanceFieldOptions.ts`) and, near the pixel, against the meshes' own fields; the cones'
 * unoccluded directions sum to a bent normal, which the sky light's diffuse light is read along and its specular light is
 * occluded by (the indirect light's pass: `lighting/deferred/indirectPassWgsl.ts`). It is drawn when the sky light is dynamic,
 * casts shadows, and the bounce is off (with it on, its probes carry the sky and the screen probes its visibility). The
 * light's own settings
 * (`modules/sky/skyLight.ts`: the distance, contrast, exponent, minimum, tint and combine mode) shape what it makes
 * of the bent normal. Each setting is the reference's console variable of the name in the parentheses, with its
 * default; lengths are in the reference's unit, the centimetre, as the sky light's.
 * - `distanceFieldOcclusion` (`r.DistanceFieldAO`, on) and `distanceFieldOcclusionQuality` (`r.AOQuality`, 2): whether
 *   it is allowed, and its method, 0 off, 1 medium (the global field alone), 2 high (the meshes' fields too);
 * - `distanceFieldOcclusionObjects` (`r.AOObjectDistanceField`, on): whether the meshes' fields are traced, at the
 *   high quality, for the first stretch of each cone (`globalDistanceFieldStartDistance`);
 * - `distanceFieldOcclusionStepExponentScale` (`r.AOStepExponentScale`, 0.5): the exponent that spaces the samples
 *   along a cone, in the meshes' fields;
 * - `distanceFieldOcclusionMaxViewDistance` (`r.AOMaxViewDistance`, 20000 cm, held to 65000): the farthest a pixel is
 *   lit by it; past it the sky is unoccluded, faded over the last `1 - distanceFieldOcclusionViewFadeDistanceScale`
 *   of it (`r.AOViewFadeDistanceScale`, 0.7, below 1);
 * - `distanceFieldOcclusionSampleSet` (`r.AOSampleSet`, 1): 0 the original cone directions, 1 the relaxed ones;
 *   `distanceFieldOcclusionJitterConeDirections` (`r.AOJitterConeDirections`, off): turn them by a random angle
 *   each image;
 * - `distanceFieldOcclusionUseJitter` (`r.AOUseJitter`, on): the cones' grid jitters over four images, for four
 *   times the samples once the history has them; `distanceFieldOcclusionTraverseMips` (`r.DistanceFieldAO.TraverseMips`,
 *   on): the cone steps through a mesh's field climb to its coarser mips away from the surface;
 * - `distanceFieldOcclusionUseHistory` (`r.AOUseHistory`, on), `distanceFieldOcclusionHistoryWeight`
 *   (`r.AOHistoryWeight`, 0.85), `distanceFieldOcclusionHistoryDistanceThreshold` (`r.AOHistoryDistanceThreshold`,
 *   30 cm) and `distanceFieldOcclusionHistoryStabilityPass` (`r.AOHistoryStabilityPass`, on; the high quality
 *   only): the temporal filter, the share of the last image it keeps, the distance past which a history value is
 *   another surface's, and the pass that fills the values it dropped from their stable neighbours;
 * - `distanceFieldOcclusionSpecularMode` (`r.AOSpecularOcclusionMode`, 1): 0 occludes the specular light by the bent
 *   normal's length, 1 by the intersection of the reflection cone with the unoccluded one;
 *   `skyLightSpecularOcclusionStrength` (`r.SkySpecularOcclusionStrength`, 1, at least 0.1 where it is used): the
 *   strength of that intersection;
 * - `distanceFieldOcclusionObjectsPerCullTile` (`r.AOAverageObjectsPerCullTile`, 512): the room each screen tile has
 *   for the meshes that reach it.
 */
export const DISTANCE_FIELD_OCCLUSION_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the dynamic sky light is occluded by the distance fields, where it casts shadows and
     *  no screen probes light the pixels; true by default. @defaultValue true */
    distanceFieldOcclusion: flag('distanceFieldOcclusion', true),
    /** The method, 0 off, 1 the global distance field alone, 2 the meshes' own fields too; 2 by
     *  default. Takes a whole number from 0 to 2. @defaultValue 2 */
    distanceFieldOcclusionQuality: integer('distanceFieldOcclusionQuality', 2, [0, 2]),
    /** Whether the meshes' own fields are traced for the first stretch of each cone, at quality 2;
     *  true by default. @defaultValue true */
    distanceFieldOcclusionObjects: flag('distanceFieldOcclusionObjects', true),
    /** The exponent that spaces the samples along a cone in the meshes' fields, at least 0; 0.5 by
     *  default. Takes a finite number of at least 0. @defaultValue 0.5 */
    distanceFieldOcclusionStepExponentScale: nonNegative(
      'distanceFieldOcclusionStepExponentScale',
      0.5,
    ),
    /** The farthest a pixel is lit by it, in centimetres, held to 65000; past it the sky is
     *  unoccluded. Takes a finite number of at least 0. @defaultValue 20000 */
    distanceFieldOcclusionMaxViewDistance: nonNegative(
      'distanceFieldOcclusionMaxViewDistance',
      20000,
    ),
    /** The share of the view distance past which the occlusion fades out, 0 to just under 1; 0.7 by
     *  default. Takes a number from 0 to 0.999999. @defaultValue 0.7 */
    distanceFieldOcclusionViewFadeDistanceScale: number(
      'distanceFieldOcclusionViewFadeDistanceScale',
      0.7,
      [0, 0.999999],
    ),
    /** The cones directions, 0 the original ones, 1 the relaxed ones; 1 by default. Takes a whole
     *  number from 0 to 1. @defaultValue 1 */
    distanceFieldOcclusionSampleSet: integer('distanceFieldOcclusionSampleSet', 1, [0, 1]),
    /** Whether the cones are turned by a random angle each image; false by default. @defaultValue
     *  false */
    distanceFieldOcclusionJitterConeDirections: flag(
      'distanceFieldOcclusionJitterConeDirections',
      false,
    ),
    /** Whether the cones' grid jitters over four images, for four times the samples once the
     *  history has them; true by default. @defaultValue true */
    distanceFieldOcclusionUseJitter: flag('distanceFieldOcclusionUseJitter', true),
    /** Whether a cone through a mesh's field climbs to its coarser mips away from the surface; true
     *  by default. @defaultValue true */
    distanceFieldOcclusionTraverseMips: flag('distanceFieldOcclusionTraverseMips', true),
    /** Whether the last image's occlusion is blended in; true by default. @defaultValue true */
    distanceFieldOcclusionUseHistory: flag('distanceFieldOcclusionUseHistory', true),
    /** Whether the values that dropped their history are filled from the stable ones round them, at
     *  quality 2; true by default. @defaultValue true */
    distanceFieldOcclusionHistoryStabilityPass: flag(
      'distanceFieldOcclusionHistoryStabilityPass',
      true,
    ),
    /** The share of the last image the temporal filter keeps, at least 0; 0.85 by default. Takes a
     *  finite number of at least 0. @defaultValue 0.85 */
    distanceFieldOcclusionHistoryWeight: nonNegative('distanceFieldOcclusionHistoryWeight', 0.85),
    /** The distance in centimetres past which a history value is another surface's, at least 0; 30
     *  by default. Takes a finite number of at least 0. @defaultValue 30 */
    distanceFieldOcclusionHistoryDistanceThreshold: nonNegative(
      'distanceFieldOcclusionHistoryDistanceThreshold',
      30,
    ),
    /** How the specular light is occluded, 0 by the bent normal's length, 1 by the intersection of
     *  the reflection cone with the unoccluded one; 1 by default. Takes a whole number from 0 to 1.
     *  @defaultValue 1 */
    distanceFieldOcclusionSpecularMode: integer('distanceFieldOcclusionSpecularMode', 1, [0, 1]),
    /** The strength of the specular occlusion by that intersection, used from 0.1 up (a value below
     *  is raised to 0.1); 1 by default. Takes a finite number of at least 0. @defaultValue 1 */
    skyLightSpecularOcclusionStrength: nonNegative('skyLightSpecularOcclusionStrength', 1),
    /** The room a screen tile has for the meshes that reach it, at least 1; 512 by default. Takes a
     *  whole number of at least 1. @defaultValue 512 */
    distanceFieldOcclusionObjectsPerCullTile: count(
      'distanceFieldOcclusionObjectsPerCullTile',
      512,
      1,
    ),
  }))()

/** The fields of the distance-field occlusion's settings. */
export type DistanceFieldOcclusionField = keyof typeof DISTANCE_FIELD_OCCLUSION_RULES

/** What a host writes for the distance-field occlusion: any of its fields. */
export type DistanceFieldOcclusionOptions = SettingOptions<typeof DISTANCE_FIELD_OCCLUSION_RULES>

/** The distance-field occlusion's settings as resolved. */
export type DistanceFieldOcclusionValues = SettingValues<typeof DISTANCE_FIELD_OCCLUSION_RULES>

/** The farthest a pixel's depth is held to: its scene depth is kept in a half float. */
const LARGEST_VIEW_DISTANCE = 65000

/** What the passes read of the settings. */
export interface DistanceFieldOcclusionSettings {
  /** Whether it is allowed at all: the switch on and a quality of 1 or more (`UseDistanceFieldAO`). */
  allowed: boolean
  /** Whether the meshes' fields are traced: the switch on and the high quality (`UseAOObjectDistanceField`). */
  objects: boolean
  /** Whether the history's stability pass runs: its switch and the high quality (`UseAOHistoryStabilityPass`). */
  stabilityPass: boolean
  stepExponentScale: number
  /** The farthest a pixel is lit by it, held to 65000 cm. */
  maxViewDistance: number
  viewFadeDistanceScale: number
  relaxedSampleSet: boolean
  jitterConeDirections: boolean
  useJitter: boolean
  traverseMips: boolean
  useHistory: boolean
  historyWeight: number
  historyDistanceThreshold: number
  specularMode: number
  /** The strength of the specular occlusion, held to the 0.1 under which the reference lifts it. */
  specularStrength: number
  objectsPerCullTile: number
}

/** The occlusion's numbers from its resolved values (`DistanceFieldOcclusionValues`), written into
 *  `into` — a record a reader holds and asks again at each image —, a new one by default. */
export function resolveDistanceFieldOcclusion(
  values: DistanceFieldOcclusionValues,
  into = {} as DistanceFieldOcclusionSettings,
): DistanceFieldOcclusionSettings {
  const quality = values.distanceFieldOcclusionQuality
  into.allowed = values.distanceFieldOcclusion && quality >= 1
  into.objects = values.distanceFieldOcclusionObjects && quality >= 2
  into.stabilityPass = values.distanceFieldOcclusionHistoryStabilityPass && quality >= 2
  into.stepExponentScale = values.distanceFieldOcclusionStepExponentScale
  into.maxViewDistance = Math.min(
    values.distanceFieldOcclusionMaxViewDistance,
    LARGEST_VIEW_DISTANCE,
  )
  into.viewFadeDistanceScale = values.distanceFieldOcclusionViewFadeDistanceScale
  into.relaxedSampleSet = values.distanceFieldOcclusionSampleSet !== 0
  into.jitterConeDirections = values.distanceFieldOcclusionJitterConeDirections
  into.useJitter = values.distanceFieldOcclusionUseJitter
  into.traverseMips = values.distanceFieldOcclusionTraverseMips
  into.useHistory = values.distanceFieldOcclusionUseHistory
  into.historyWeight = values.distanceFieldOcclusionHistoryWeight
  into.historyDistanceThreshold = values.distanceFieldOcclusionHistoryDistanceThreshold
  into.specularMode = values.distanceFieldOcclusionSpecularMode
  into.specularStrength = Math.max(values.skyLightSpecularOcclusionStrength, 0.1)
  into.objectsPerCullTile = values.distanceFieldOcclusionObjectsPerCullTile
  return into
}
