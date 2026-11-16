// The one shape the light store keeps every light in (`storeTable.ts`).
import type { SceneLight } from './contracts.ts'

/**
 * EVERY LIGHT THE STORE KEEPS, IN ONE SHAPE: each field a light may hold, in one order, those it
 * names none undefined, whatever its kind. The frame reads the lights' fields at each image (the
 * shadows' plan, the projection's lights): across lights of other shapes, a field one holds as a
 * fraction and another holds none is boxed at each read, and every fraction of a light of a shape
 * the read has not met too; across one shape, a read is the field's own number, nothing made. A
 * field undefined reads as one absent (`light.x ?? its default`, `unused`), and the host's copy
 * holds only the fields the light names (`cloneSceneLight`). Every field of `SceneLight` is listed:
 * one left out is a type error, never a field dropped.
 */
const SHAPE: { [K in keyof Required<SceneLight>]: undefined } = {
  id: undefined,
  kind: undefined,
  position: undefined,
  direction: undefined,
  color: undefined,
  intensity: undefined,
  intensityUnits: undefined,
  range: undefined,
  innerConeAngle: undefined,
  outerConeAngle: undefined,
  angularRadius: undefined,
  softAngle: undefined,
  atmosphereSun: undefined,
  atmosphereSunIndex: undefined,
  forwardShadingPriority: undefined,
  right: undefined,
  size: undefined,
  lightingChannels: undefined,
  castsShadow: undefined,
  fogScattering: undefined,
  mobility: undefined,
  shadowsFog: undefined,
  transmission: undefined,
  castHairDeepShadow: undefined,
  castTranslucentShadows: undefined,
  hairDeepShadowLayerDistribution: undefined,
  shadowBias: undefined,
  shadowSlopeBias: undefined,
  shadowSharpen: undefined,
  shadowResolutionScale: undefined,
  useTemperature: undefined,
  temperatureKelvin: undefined,
  sunDiskTint: undefined,
  shadowsAir: undefined,
  transmittancePerPixel: undefined,
  lightFunction: undefined,
  lightFunctionScale: undefined,
  lightFunctionFadeDistance: undefined,
  lightFunctionDisabledBrightness: undefined,
  lightFunctionConeAngle: undefined,
  shaftOcclusion: undefined,
  shaftOcclusionDarkness: undefined,
  shaftOcclusionDepthRange: undefined,
  shaftOverrideDirection: undefined,
  shaftBloom: undefined,
  shaftBloomScale: undefined,
  shaftBloomThreshold: undefined,
  shaftBloomMaxBrightness: undefined,
  shaftBloomTint: undefined,
  shadowsClouds: undefined,
  castCloudShadows: undefined,
  cloudShadowStrength: undefined,
  cloudShadowOnAtmosphereStrength: undefined,
  cloudShadowOnSurfaceStrength: undefined,
  cloudShadowDepthBiasKm: undefined,
  cloudShadowExtentKm: undefined,
  cloudShadowResolutionScale: undefined,
  cloudShadowRaySamplesScale: undefined,
  cloudScatteredLuminanceScale: undefined,
  contactShadowLength: undefined,
  contactShadowLengthInWorldSpace: undefined,
  contactShadowCastingIntensity: undefined,
  contactShadowNonCastingIntensity: undefined,
  indirectLightingIntensity: undefined,
  castRayTracedShadow: undefined,
  rayTracedShadowSamplesPerPixel: undefined,
  shadowDistance: undefined,
  shadowCascades: undefined,
  shadowCascadeExponent: undefined,
  shadowCascadeTransition: undefined,
  distanceFieldShadows: undefined,
  distanceFieldShadowDistance: undefined,
  distanceFieldShadowTraceDistance: undefined,
  distanceFieldShadowRayStartOffsetDepthScale: undefined,
  shadowDistanceFadeoutFraction: undefined,
  barnDoorAngle: undefined,
  barnDoorLength: undefined,
  emitterRadius: undefined,
  emitterLength: undefined,
  emitterSoftRadius: undefined,
  emitterAxis: undefined,
  inverseSquared: undefined,
  radialExponent: undefined,
  diffuseShare: undefined,
  specularShare: undefined,
  inverseExposureBlend: undefined,
  maxDrawDistance: undefined,
  maxDistanceFadeRange: undefined,
  sourceTexture: undefined,
  sourceTextureScale: undefined,
  sourceTextureOffset: undefined,
  iesProfile: undefined,
  useIesBrightness: undefined,
  iesBrightnessScale: undefined,
  iesBrightness: undefined,
}

/** The fields of the shape, in its order: a call marked pure, so a bundle that keeps no light record
 *  keeps neither it nor the shape. */
const FIELDS = /* @__PURE__ */ Object.keys(SHAPE) as (keyof SceneLight)[]

/** `light` as the store keeps it (see above): a record of its own in the one shape, each field the
 *  light's. Made where a light is added or changed, never on the frame path. */
export function lightRecordOf(light: SceneLight): SceneLight {
  const record: Record<string, unknown> = { ...SHAPE }
  for (const field of FIELDS) record[field] = light[field]
  return record as unknown as SceneLight
}
