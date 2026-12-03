import {
  countSetting as count,
  flagSetting as flag,
  nonNegativeSetting as nonNegative,
  positiveSetting as positive,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/**
 * The software trace of the indirect light and the reflections through the meshes' own distance fields
 * (`packages/sdk-browser/src/lighting/rays/meshTrace/`), in place of the world field alone
 * (`./worldFieldOptions.ts`) over the first stretch of each ray. It is more exact, and costs more where
 * meshes overlap. The view's meshes are culled to a grid of cells along the screen and the depth, each ray of a
 * pixel marching through the meshes its cell lists; the global field takes the ray over past
 * `meshFieldTraceDistance`. Each setting has its default; lengths are in centimetres.
 * - `meshFieldTrace` (`r.…TraceMeshSDFs`, the project's detail tracing, on here) and `meshFieldTraceAllow`
 *   (`r.…TraceMeshSDFs.Allow`, on, the quality's): whether the rays trace the meshes' fields; both must hold,
 *   and the device must grant the storage buffers a stage binds (nine the view probes', ten the reflections'), else its
 *   rays go to the global field, and the session is told once (a `mesh-trace-refused` warning), as it is of a grid whose
 *   cells do not fit a binding. On by default: alone, the global field's finest voxel (some 20 cm where rays march it)
 *   holds a surface and what stands on it as one, so a ray leaving a floor at a pillar's foot or under a car meets their blend
 *   — a mirror shows ragged dark shapes there, and the view probes' rays march the same blend —, where the meshes' fields
 *   keep each surface to its own voxels;
 *   `meshFieldDetailTraces` (the show flag of the detail traces, on) is the view's own switch;
 * - `viewProbeMeshFieldTrace` (`r.…ViewProbeGather.TraceMeshSDFs`, on),
 *   `reflectionMeshFieldTrace` (`r.…Reflections.TraceMeshSDFs`, on, the opaque rays only) and
 *   `directLightingMeshFieldTrace` (`r.…Scene.DirectLighting.OffscreenShadowing.TraceMeshSDFs`, on):
 *   whether the view probes' rays, the reflections' and the surface atlas's shadow rays use them;
 * - `meshFieldTraceDistance` (`r.…TraceMeshSDFs.TraceDistance`, 180 cm): the farthest a ray traces the
 *   meshes' fields, also how far a mesh's field is reached past its bounds when the view is culled;
 * - `meshFieldTraceEndDistance` (`r.…DiffuseIndirect.ImprintTraceEndDistanceFromCamera`, 4000 cm): the
 *   farthest from the camera a mesh is traced at;
 * - `meshFieldTraceAverageCulledCount` (`r.…DiffuseIndirect.MeshSDF.AverageCulledCount`, 512): the
 *   meshes a cell of the grid is expected to hold, which sizes the lists;
 * - `meshFieldTraceRadiusThreshold` (`r.…DiffuseIndirect.MeshSDF.RadiusThreshold`, 30 cm): a mesh whose
 *   bounding sphere is smaller, unless it emits light, is left out, the radius divided by the view's scene detail;
 * - `meshFieldTraceNotCoveredExpandSurfaceScale` (`...MeshSDF.NotCoveredExpandSurfaceScale`, 0.6),
 *   `meshFieldTraceNotCoveredMinStepScale` (`...MeshSDF.NotCoveredMinStepScale`, 32) and
 *   `meshFieldTraceDitheredTransparencyStepThreshold` (`...MeshSDF.DitheredTransparencyStepThreshold`, 0.1):
 *   for a mesh that is mostly two-sided (foliage), the scale of the surface's expansion, of the least step, and the
 *   noise under which a dithered ray is stopped at each step;
 * - `meshFieldTraceCullGridPixelSize` (`r.…DiffuseIndirect.CullGridPixelSize`, 64): the pixels along a cell
 *   of the grid, a power of two; `meshFieldTraceCullGridLogZScale` (`...CullGridDistributionLogZScale`, 0.01),
 *   `meshFieldTraceCullGridLogZOffset` (`...CullGridDistributionLogZOffset`, 1) and
 *   `meshFieldTraceCullGridZScale` (`...CullGridDistributionZScale`, 4): how the depth is cut into slices.
 */
export const MESH_FIELD_TRACE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the rays of the indirect light and the reflections march the meshes' own distance
     *  fields over the first stretch of each ray, in place of the world field alone (on by
     *  default): more exact — the global field holds a surface and what stands on it as one —, and
     *  dearer where meshes overlap. @defaultValue true */
    meshFieldTrace: flag('meshFieldTrace', true),
    /** The quality's allowance of the meshes' fields trace (on by default): the trace runs only
     *  where this and meshFieldTrace are both on. @defaultValue true */
    meshFieldTraceAllow: flag('meshFieldTraceAllow', true),
    /** The view's own switch of the detail traces (on by default). @defaultValue true */
    meshFieldDetailTraces: flag('meshFieldDetailTraces', true),
    /** Whether the view probes' rays march the meshes' fields (on by default, where the trace is
     *  on). @defaultValue true */
    viewProbeMeshFieldTrace: flag('viewProbeMeshFieldTrace', true),
    /** Whether the opaque reflections' rays march the meshes' fields (on by default, where the
     *  trace is on). @defaultValue true */
    reflectionMeshFieldTrace: flag('reflectionMeshFieldTrace', true),
    /** Whether the surface atlas's shadow rays march the meshes' fields (on by default, where the
     *  trace is on). @defaultValue true */
    directLightingMeshFieldTrace: flag('directLightingMeshFieldTrace', true),
    /** The farthest a ray marches the meshes' fields, in centimetres (180 by default), also how far
     *  a mesh's field is reached past its bounds when the view is culled; the world field takes the
     *  ray over from there. Takes a finite number of at least 0. @defaultValue 180 */
    meshFieldTraceDistance: nonNegative('meshFieldTraceDistance', 180),
    /** The farthest from the camera a mesh is marched at, in centimetres (4000 by default); a ray
     *  from a surface nearer than a sixth of it is whole, then fades to none at it. Takes a finite
     *  number of at least 0. @defaultValue 4000 */
    meshFieldTraceEndDistance: nonNegative('meshFieldTraceEndDistance', 4000),
    /** The meshes a cell of the view grid is expected to list (512 by default), which sizes the
     *  lists. Takes a whole number of at least 1. @defaultValue 512 */
    meshFieldTraceAverageCulledCount: count('meshFieldTraceAverageCulledCount', 512, 1),
    /** The radius, in centimetres (30 by default), under which a mesh's bounding sphere leaves it
     *  out of the grid unless it emits light, divided by the view's scene detail. Takes a finite
     *  number of at least 0. @defaultValue 30 */
    meshFieldTraceRadiusThreshold: nonNegative('meshFieldTraceRadiusThreshold', 30),
    /** For a mesh that is mostly two-sided (foliage), the scale of the surface's expansion (0.6 by
     *  default). Takes a finite number of at least 0. @defaultValue 0.6 */
    meshFieldTraceNotCoveredExpandSurfaceScale: nonNegative(
      'meshFieldTraceNotCoveredExpandSurfaceScale',
      0.6,
    ),
    /** For a mesh that is mostly two-sided, the scale of the least step (32 by default). Takes a
     *  finite number of at least 0. @defaultValue 32 */
    meshFieldTraceNotCoveredMinStepScale: nonNegative('meshFieldTraceNotCoveredMinStepScale', 32),
    /** For a mesh that is mostly two-sided, the noise under which a dithered ray is stopped at each
     *  step (0.1 by default). Takes a finite number of at least 0. @defaultValue 0.1 */
    meshFieldTraceDitheredTransparencyStepThreshold: nonNegative(
      'meshFieldTraceDitheredTransparencyStepThreshold',
      0.1,
    ),
    /** The pixels along a cell of the view grid the meshes are culled to (64 by default), rounded
     *  down to a power of two. Takes a whole number of at least 1. @defaultValue 64 */
    meshFieldTraceCullGridPixelSize: count('meshFieldTraceCullGridPixelSize', 64, 1),
    /** The scale of the logarithm of the depth in the grid's slices (0.01 by default). Takes a
     *  finite number above 0. @defaultValue 0.01 */
    meshFieldTraceCullGridLogZScale: positive('meshFieldTraceCullGridLogZScale', 0.01),
    /** The offset of the logarithm of the depth in the grid's slices (1 by default). Takes a finite
     *  number of at least 0. @defaultValue 1 */
    meshFieldTraceCullGridLogZOffset: nonNegative('meshFieldTraceCullGridLogZOffset', 1),
    /** The slices of the grid for each doubling of the depth (4 by default). Takes a finite number
     *  of at least 0. @defaultValue 4 */
    meshFieldTraceCullGridZScale: nonNegative('meshFieldTraceCullGridZScale', 4),
  }))()

/** The fields of the meshes' fields trace's settings. */
export type MeshFieldTraceField = keyof typeof MESH_FIELD_TRACE_RULES

/** What a host writes for the meshes' fields trace: any of its fields. */
export type MeshFieldTraceOptions = SettingOptions<typeof MESH_FIELD_TRACE_RULES>

/** The meshes' fields trace's settings as resolved. */
export type MeshFieldTraceValues = SettingValues<typeof MESH_FIELD_TRACE_RULES>

/** What the passes read of the settings. */
export interface MeshFieldTraceSettings {
  /** Whether the rays trace the meshes' fields at all: the switch, the quality's allowance and the view's detail flag. */
  enabled: boolean
  /** Whether the view probes' rays, the reflections' (opaque) and the surface atlas's shadow rays do. */
  viewProbes: boolean
  reflections: boolean
  directLighting: boolean
  traceDistance: number
  endDistance: number
  averageCulledCount: number
  radiusThreshold: number
  notCoveredExpandSurfaceScale: number
  notCoveredMinStepScale: number
  ditheredTransparencyStepThreshold: number
  /** The pixels along a cell of the grid, rounded down to a power of two. */
  cullGridPixelSize: number
  cullGridLogZScale: number
  cullGridLogZOffset: number
  cullGridZScale: number
}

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
