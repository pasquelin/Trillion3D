import { hitShadingOf } from '../../../../sdk-core/src/contracts/hitShadingOptions.ts'

export const hit = (over = {}) =>
  hitShadingOf({
    reflectionHardwareRayTracingHitShading: false,
    reflectionHardwareRayTracingBucketMaterials: true,
    hardwareRayTracingLightingMode: 'hitShading',
    hardwareRayTracingHitShadingAllowed: true,
    hardwareRayTracingHitShadingDirectLighting: true,
    hardwareRayTracingHitShadingShadowMode: 'soft',
    hardwareRayTracingHitShadingSkylight: 'standalone',
    hardwareRayTracingHitShadingCubeCaptures: true,
    hardwareRayTracingHitShadingForceOpaque: false,
    hardwareRayTracingHitShadingShadowTranslucencyMode: 'masked',
    reflectionMaxBounces: 5,
    reflectionRayTracedTranslucentRefractions: true,
    reflectionMaxRefractionBounces: 3,
    rayTracingLightGridResolution: 256,
    rayTracingLightGridMaxCount: 128,
    rayTracingLightGridAxis: -1,
    ...over,
  })
