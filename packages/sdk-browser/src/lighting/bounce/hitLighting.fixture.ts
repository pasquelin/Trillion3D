import { hitLightingOf } from '../../../../sdk-core/src/contracts/hitLightingOptions.ts'

export const hit = (over = {}) =>
  hitLightingOf({
    reflectionHardwareRayTracingHitLighting: false,
    reflectionHardwareRayTracingBucketMaterials: true,
    hardwareRayTracingLightingMode: 'hitLighting',
    hardwareRayTracingHitLightingAllowed: true,
    hardwareRayTracingHitLightingDirectLighting: true,
    hardwareRayTracingHitLightingShadowMode: 'soft',
    hardwareRayTracingHitLightingSkylight: 'standalone',
    hardwareRayTracingHitLightingReflectionCaptures: true,
    hardwareRayTracingHitLightingForceOpaque: false,
    hardwareRayTracingHitLightingShadowTranslucencyMode: 'masked',
    reflectionMaxBounces: 5,
    reflectionRayTracedTranslucentRefractions: true,
    reflectionMaxRefractionBounces: 3,
    rayTracingLightGridResolution: 256,
    rayTracingLightGridMaxCount: 128,
    rayTracingLightGridAxis: -1,
    ...over,
  })
