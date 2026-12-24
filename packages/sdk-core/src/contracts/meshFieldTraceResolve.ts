import type { MeshFieldTraceSettings, MeshFieldTraceValues } from './meshFieldTraceOptions.ts'

// The mesh field trace's settings resolved, which the renderer alone reads: apart from their rules,
// which a world's options are checked by, so that the core holds none of it.

/** The largest power of two that does not exceed the whole number `n` of at least 1. Not
 *  `floorPow2`, which wraps from 2^32, where this setting may go. */
const powerOfTwoBelow = (n: number) => 2 ** Math.floor(Math.log2(n))

/** The trace's numbers from its resolved values (`MeshFieldTraceValues`). */
export function resolveMeshFieldTrace(values: MeshFieldTraceValues): MeshFieldTraceSettings {
  return {
    enabled: values.meshFieldTrace && values.meshFieldTraceAllow && values.meshFieldDetailTraces,
    viewProbes: values.viewProbeMeshFieldTrace,
    reflections: values.reflectionMeshFieldTrace,
    directLighting: values.directLightingMeshFieldTrace,
    traceDistance: values.meshFieldTraceDistance,
    endDistance: values.meshFieldTraceEndDistance,
    averageCulledCount: values.meshFieldTraceAverageCulledCount,
    radiusThreshold: values.meshFieldTraceRadiusThreshold,
    notCoveredExpandSurfaceScale: values.meshFieldTraceNotCoveredExpandSurfaceScale,
    notCoveredMinStepScale: values.meshFieldTraceNotCoveredMinStepScale,
    ditheredTransparencyStepThreshold: values.meshFieldTraceDitheredTransparencyStepThreshold,
    cullGridPixelSize: powerOfTwoBelow(values.meshFieldTraceCullGridPixelSize),
    cullGridLogZScale: values.meshFieldTraceCullGridLogZScale,
    cullGridLogZOffset: values.meshFieldTraceCullGridLogZOffset,
    cullGridZScale: values.meshFieldTraceCullGridZScale,
  }
}
