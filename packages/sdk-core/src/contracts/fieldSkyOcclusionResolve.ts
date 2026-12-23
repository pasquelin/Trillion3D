import type {
  FieldSkyOcclusionSettings,
  FieldSkyOcclusionValues,
} from './fieldSkyOcclusionOptions.ts'

// The field-sky occlusion's settings resolved, which the renderer alone reads: apart from their
// rules, which a world's options are checked by, so that the core holds none of it.

/** The farthest a pixel's depth is held to: its scene depth is kept in a half float. */
const LARGEST_VIEW_DISTANCE = 65000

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
  into.maxViewDistance = Math.min(values.fieldSkyOcclusionMaxViewDistance, LARGEST_VIEW_DISTANCE)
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
