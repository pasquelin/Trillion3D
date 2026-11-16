import type { FieldSkyOcclusionField } from '../contracts/fieldSkyOcclusionOptions.ts'

/** What each setting of the sky light's field-sky occlusion means (`../contracts/fieldSkyOcclusionOptions.ts`). */
export const FIELD_SKY_OCCLUSION_MEANINGS: Readonly<
  Record<FieldSkyOcclusionField, string>
> = {
  fieldSkyOcclusion:
    'Whether the dynamic sky light is occluded by the distance fields, where it casts shadows and no view probes light the pixels; true by default.',
  fieldSkyOcclusionQuality:
    "The method, 0 off, 1 the world field alone, 2 the meshes' own fields too; 2 by default.",
  fieldSkyOcclusionObjects:
    "Whether the meshes' own fields are traced for the first stretch of each cone, at quality 2; true by default.",
  fieldSkyOcclusionStepExponentScale:
    "The exponent that spaces the samples along a cone in the meshes' fields, at least 0; 0.5 by default.",
  fieldSkyOcclusionMaxViewDistance:
    'The farthest a pixel is lit by it, in centimetres, held to 65000; past it the sky is unoccluded. 20000 by default.',
  fieldSkyOcclusionViewFadeDistanceScale:
    'The share of the view distance past which the occlusion fades out, 0 to just under 1; 0.7 by default.',
  fieldSkyOcclusionSampleSet:
    'The cones directions, 0 the original ones, 1 the relaxed ones; 1 by default.',
  fieldSkyOcclusionJitterConeDirections:
    'Whether the cones are turned by a random angle each image; false by default.',
  fieldSkyOcclusionUseJitter:
    "Whether the cones' grid jitters over four images, for four times the samples once the history has them; true by default.",
  fieldSkyOcclusionTraverseMips:
    "Whether a cone through a mesh's field climbs to its coarser mips away from the surface; true by default.",
  fieldSkyOcclusionUseHistory:
    "Whether the last image's occlusion is blended in; true by default.",
  fieldSkyOcclusionHistoryStabilityPass:
    'Whether the values that dropped their history are filled from the stable ones round them, at quality 2; true by default.',
  fieldSkyOcclusionHistoryWeight:
    'The share of the last image the temporal filter keeps, at least 0; 0.85 by default.',
  fieldSkyOcclusionHistoryDistanceThreshold:
    "The distance in centimetres past which a history value is another surface's, at least 0; 30 by default.",
  fieldSkyOcclusionSpecularMode:
    "How the specular light is occluded, 0 by the bent normal's length, 1 by the intersection of the reflection cone with the unoccluded one; 1 by default.",
  skyLightSpecularOcclusionStrength:
    'The strength of the specular occlusion by that intersection, used from 0.1 up (a value below is raised to 0.1); 1 by default.',
  fieldSkyOcclusionObjectsPerCullTile:
    'The room a screen tile has for the meshes that reach it, at least 1; 512 by default.',
}
