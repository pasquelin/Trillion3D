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
 * the sky each pixel's surface sees, found by tracing nine cones over its hemisphere against the world field (`./worldFieldOptions.ts`) and, near the pixel, against the meshes' own fields; the cones'
 * unoccluded directions sum to a bent normal, which the sky light's diffuse light is read along and its specular light is
 * occluded by (the indirect light's pass: `lighting/deferred/indirectPassWgsl.ts`). It is drawn when the sky light is dynamic,
 * casts shadows, and the bounce is off (with it on, its probes carry the sky and the view probes its visibility). The
 * light's own settings
 * (`modules/sky/skyLight.ts`: the distance, contrast, exponent, minimum, tint and combine mode) shape what it makes
 * of the bent normal. Each setting is the reference's console variable of the name in the parentheses, with its
 * default; lengths are in the reference's unit, the centimetre, as the sky light's.
 * - `fieldSkyOcclusion` (on) and `fieldSkyOcclusionQuality` (2): whether
 *   it is allowed, and its method, 0 off, 1 medium (the global field alone), 2 high (the meshes' fields too);
 * - `fieldSkyOcclusionObjects` (on): whether the meshes' fields are traced, at the
 *   high quality, for the first stretch of each cone (`worldFieldStartDistance`);
 * - `fieldSkyOcclusionStepExponentScale` (0.5): the exponent that spaces the samples
 *   along a cone, in the meshes' fields;
 * - `fieldSkyOcclusionMaxViewDistance` (20000 cm, held to 65000): the farthest a pixel is
 *   lit by it; past it the sky is unoccluded, faded over the last `1 - fieldSkyOcclusionViewFadeDistanceScale`
 * of it (0.7, below 1);
 * - `fieldSkyOcclusionSampleSet` (1): 0 the original cone directions, 1 the relaxed ones;
 * `fieldSkyOcclusionJitterConeDirections` (off): turn them by a random angle
 *   each image;
 * - `fieldSkyOcclusionUseJitter` (on): the cones' grid jitters over four images, for four
 * times the samples once the history has them; `fieldSkyOcclusionTraverseMips` (
 *   on): the cone steps through a mesh's field climb to its coarser mips away from the surface;
 * - `fieldSkyOcclusionUseHistory` (on), `fieldSkyOcclusionHistoryWeight`
 * (0.85), `fieldSkyOcclusionHistoryDistanceThreshold` (
 * 30 cm) and `fieldSkyOcclusionHistoryStabilityPass` (on; the high quality
 *   only): the temporal filter, the share of the last image it keeps, the distance past which a history value is
 *   another surface's, and the pass that fills the values it dropped from their stable neighbours;
 * - `fieldSkyOcclusionSpecularMode` (1): 0 occludes the specular light by the bent
 *   normal's length, 1 by the intersection of the reflection cone with the unoccluded one;
 * `skyLightSpecularOcclusionStrength` (1, at least 0.1 where it is used): the
 *   strength of that intersection;
 * - `fieldSkyOcclusionObjectsPerCullTile` (512): the room each screen tile has
 *   for the meshes that reach it.
 */
export const FIELD_SKY_OCCLUSION_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the dynamic sky light is occluded by the distance fields, where it casts shadows and
     *  no view probes light the pixels; true by default. @defaultValue true */
    fieldSkyOcclusion: flag('fieldSkyOcclusion', true),
    /** The method, 0 off, 1 the world field alone, 2 the meshes' own fields too; 2 by
     *  default. Takes a whole number from 0 to 2. @defaultValue 2 */
    fieldSkyOcclusionQuality: integer('fieldSkyOcclusionQuality', 2, [0, 2]),
    /** Whether the meshes' own fields are traced for the first stretch of each cone, at quality 2;
     *  true by default. @defaultValue true */
    fieldSkyOcclusionObjects: flag('fieldSkyOcclusionObjects', true),
    /** The exponent that spaces the samples along a cone in the meshes' fields, at least 0; 0.5 by
     *  default. Takes a finite number of at least 0. @defaultValue 0.5 */
    fieldSkyOcclusionStepExponentScale: nonNegative(
      'fieldSkyOcclusionStepExponentScale',
      0.5,
    ),
    /** The farthest a pixel is lit by it, in centimetres, held to 65000; past it the sky is
     *  unoccluded. Takes a finite number of at least 0. @defaultValue 20000 */
    fieldSkyOcclusionMaxViewDistance: nonNegative(
      'fieldSkyOcclusionMaxViewDistance',
      20000,
    ),
    /** The share of the view distance past which the occlusion fades out, 0 to just under 1; 0.7 by
     *  default. Takes a number from 0 to 0.999999. @defaultValue 0.7 */
    fieldSkyOcclusionViewFadeDistanceScale: number(
      'fieldSkyOcclusionViewFadeDistanceScale',
      0.7,
      [0, 0.999999],
    ),
    /** The cones directions, 0 the original ones, 1 the relaxed ones; 1 by default. Takes a whole
     *  number from 0 to 1. @defaultValue 1 */
    fieldSkyOcclusionSampleSet: integer('fieldSkyOcclusionSampleSet', 1, [0, 1]),
    /** Whether the cones are turned by a random angle each image; false by default. @defaultValue
     *  false */
    fieldSkyOcclusionJitterConeDirections: flag(
      'fieldSkyOcclusionJitterConeDirections',
      false,
    ),
    /** Whether the cones' grid jitters over four images, for four times the samples once the
     *  history has them; true by default. @defaultValue true */
    fieldSkyOcclusionUseJitter: flag('fieldSkyOcclusionUseJitter', true),
    /** Whether a cone through a mesh's field climbs to its coarser mips away from the surface; true
     *  by default. @defaultValue true */
    fieldSkyOcclusionTraverseMips: flag('fieldSkyOcclusionTraverseMips', true),
    /** Whether the last image's occlusion is blended in; true by default. @defaultValue true */
    fieldSkyOcclusionUseHistory: flag('fieldSkyOcclusionUseHistory', true),
    /** Whether the values that dropped their history are filled from the stable ones round them, at
     *  quality 2; true by default. @defaultValue true */
    fieldSkyOcclusionHistoryStabilityPass: flag(
      'fieldSkyOcclusionHistoryStabilityPass',
      true,
    ),
    /** The share of the last image the temporal filter keeps, at least 0; 0.85 by default. Takes a
     *  finite number of at least 0. @defaultValue 0.85 */
    fieldSkyOcclusionHistoryWeight: nonNegative('fieldSkyOcclusionHistoryWeight', 0.85),
    /** The distance in centimetres past which a history value is another surface's, at least 0; 30
     *  by default. Takes a finite number of at least 0. @defaultValue 30 */
    fieldSkyOcclusionHistoryDistanceThreshold: nonNegative(
      'fieldSkyOcclusionHistoryDistanceThreshold',
      30,
    ),
    /** How the specular light is occluded, 0 by the bent normal's length, 1 by the intersection of
     *  the reflection cone with the unoccluded one; 1 by default. Takes a whole number from 0 to 1.
     *  @defaultValue 1 */
    fieldSkyOcclusionSpecularMode: integer('fieldSkyOcclusionSpecularMode', 1, [0, 1]),
    /** The strength of the specular occlusion by that intersection, used from 0.1 up (a value below
     *  is raised to 0.1); 1 by default. Takes a finite number of at least 0. @defaultValue 1 */
    skyLightSpecularOcclusionStrength: nonNegative('skyLightSpecularOcclusionStrength', 1),
    /** The room a screen tile has for the meshes that reach it, at least 1; 512 by default. Takes a
     *  whole number of at least 1. @defaultValue 512 */
    fieldSkyOcclusionObjectsPerCullTile: count(
      'fieldSkyOcclusionObjectsPerCullTile',
      512,
      1,
    ),
  }))()

/** The fields of the field-sky occlusion's settings. */
export type FieldSkyOcclusionField = keyof typeof FIELD_SKY_OCCLUSION_RULES

/** What a host writes for the field-sky occlusion: any of its fields. */
export type FieldSkyOcclusionOptions = SettingOptions<typeof FIELD_SKY_OCCLUSION_RULES>

/** The field-sky occlusion's settings as resolved. */
export type FieldSkyOcclusionValues = SettingValues<typeof FIELD_SKY_OCCLUSION_RULES>

/** The farthest a pixel's depth is held to: its scene depth is kept in a half float. */
const LARGEST_VIEW_DISTANCE = 65000

/** What the passes read of the settings. */
export interface FieldSkyOcclusionSettings {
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

/** The occlusion's numbers from its resolved values (`FieldSkyOcclusionValues`), written into
 *  `into` — a record a reader holds and asks again at each image —, a new one by default. */
export function resolveFieldSkyOcclusion(
  values: FieldSkyOcclusionValues,
  into = {} as FieldSkyOcclusionSettings,
): FieldSkyOcclusionSettings {
  const quality = values.fieldSkyOcclusionQuality
  into.allowed = values.fieldSkyOcclusion && quality >= 1
  into.objects = values.fieldSkyOcclusionObjects && quality >= 2
  into.stabilityPass = values.fieldSkyOcclusionHistoryStabilityPass && quality >= 2
  into.stepExponentScale = values.fieldSkyOcclusionStepExponentScale
  into.maxViewDistance = Math.min(
    values.fieldSkyOcclusionMaxViewDistance,
    LARGEST_VIEW_DISTANCE,
  )
  into.viewFadeDistanceScale = values.fieldSkyOcclusionViewFadeDistanceScale
  into.relaxedSampleSet = values.fieldSkyOcclusionSampleSet !== 0
  into.jitterConeDirections = values.fieldSkyOcclusionJitterConeDirections
  into.useJitter = values.fieldSkyOcclusionUseJitter
  into.traverseMips = values.fieldSkyOcclusionTraverseMips
  into.useHistory = values.fieldSkyOcclusionUseHistory
  into.historyWeight = values.fieldSkyOcclusionHistoryWeight
  into.historyDistanceThreshold = values.fieldSkyOcclusionHistoryDistanceThreshold
  into.specularMode = values.fieldSkyOcclusionSpecularMode
  into.specularStrength = Math.max(values.skyLightSpecularOcclusionStrength, 0.1)
  into.objectsPerCullTile = values.fieldSkyOcclusionObjectsPerCullTile
  return into
}
