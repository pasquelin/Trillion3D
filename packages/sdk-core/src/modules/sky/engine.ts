/**
 * The sky's door to the rest of the core and the engine: the descriptor's parts, the quality
 * settings and the light fields of the module, re-exported from the files that declare them,
 * nothing else. Light: no code of the module is loaded behind it.
 */

export { BACKDROP_RULES, resolveBackdrop } from './backdrop.ts'
export { CLOUD_MATERIAL_RULES } from './cloudMaterial.ts'
export { CLOUD_RULES, resolveCloudPart } from './clouds.ts'
export type { CloudPart } from './clouds.ts'
export { CLOUD_SHADOW_LIGHT_RULES, resolveCloudShadowLight } from './cloudShadow.ts'
export type { CloudSkyOcclusionLight } from './cloudSkyOcclusion.ts'
export {
  SKY_MODULE,
  checkSkyOption,
  namesOtherFogLaw,
  resolveSky,
  skyAtQuality,
} from './descriptor.ts'
export type { ResolvedSky } from './descriptor.ts'
export { DEFAULT_SKY_QUALITY, SKY_QUALITY_RULES, SKY_QUALITY_RULES_BY_GROUP } from './quality.ts'
export type { SkyQualityField, SkyQualityOptions, SkyQualityValues } from './quality.ts'
export { IMAGE_EFFECTS_RULES } from './qualityLight.ts'
export { SKY_PRESET_LEVELS } from './qualityPresets.ts'
export {
  SKY_LIGHT_RULES,
  lowerHemisphereOf,
  resolveSkyLight,
  skyLightColor,
  skyLightGetsCube,
  skyLightShines,
  skyLightSource,
} from './skyLight.ts'
export type { SkyLightPart } from './skyLight.ts'
export { renewSkyLightCubemap, resolveSkyLightCubemap } from './skyLightCubemap.ts'
export type { SkyLightCubemap } from './skyLightCubemap.ts'
export { SUN_LEVEL_FIELDS, SUN_LIGHT_RULES } from './sunPart.ts'
