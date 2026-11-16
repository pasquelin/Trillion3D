/** THE REFLECTIONS' KERNELS, compiled once a device and followed as the surface cache's light format moves: the
 *  trace stages (`createTraceStages`) built over the layouts of `reflectionPipelines.ts`. */
import { oncePerDeviceKey } from '../../gpu/core/oncePerDevice.ts'
import { WORD_LIGHT_FORMAT, type LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { hasFloat32Filterable } from '../../gpu/core/float32Filterable.ts'
import { validatedOrWhy } from '../../gpu/core/errorScope.ts'
import { shaderErrors } from '../../gpu/core/shaderModule.ts'
import { hasSubgroupsOf } from '../../gpu/core/subgroups.ts'
import { MARCH_VIRTUAL_LANES } from '../../visibility/hiz/gpu/screenMarchLanes.ts'
import { reflectionLayout } from './reflectionPipelines.ts'
import { reflectionTraceShader } from './trace/trace.ts'
import { traceLayouts } from './trace/traceBindings.ts'
import { createTraceStages } from './trace/traceEncode.ts'
import { startReflectionMeshes } from './trace/meshes.ts'

/** The reflection's kernels — the tiles' classification, the trace, reuse, accumulation and filter of
 *  both surfaces — compiled once a device under one validation scope, refused with the compiler's or the device's words, with the counting of the rays
 *  (`statistics`, `reflectionStatistics`) or without it, each kept apart, and for the format the surface cache's final light is stored in
 *  (`light`): a format that moved brings kernels of its own. */
const kernelsOf = (statistics: boolean) =>
  oncePerDeviceKey(async (device: GPUDevice, light: LightAtlasFormat) => {
    // Why the module did not compile, by the compiler's own words.
    let failed: string | undefined
    const made = await validatedOrWhy(device, async () => {
      // The minimum occupancy counts the lanes of a subgroup of 32: the subgroups' sum where the device runs subgroups of exactly that size, so that it
      // is the number the polyfill gives, else the count the workgroup keeps, over virtual subgroups of 32.
      const wave32 = hasSubgroupsOf(device, MARCH_VIRTUAL_LANES)
      const lanes = wave32 ? 'native' : 'polyfill'
      const label = 'Trillion3D reflection trace (subgroups of 32 ' + lanes + ')'
      const trace = device.createShaderModule({
        label,
        code: reflectionTraceShader(
          statistics,
          false,
          lanes,
          light,
          undefined,
          undefined,
          undefined,
          hasFloat32Filterable(device.features),
        ),
      })
      // Every layout is made before the first `await`, in the scope.
      const group = reflectionLayout(device),
        layouts = traceLayouts(device, statistics, light)
      const errors = await shaderErrors(trace)
      if (errors.length) {
        failed = `${label}: ${errors.map((error) => error.message).join('\n')}`
        return undefined
      }
      const stages = await createTraceStages(device, { trace }, group, layouts)
      return { ...stages, light }
    })
    if (!made.value)
      throw new Error(
        `WEBGPU_REFLECTIONS_UNAVAILABLE: ${failed ?? made.refused ?? 'the device made no kernel'}`,
      )
    // The meshes' fields stage, on by default, started beside them and not waited for: out of the scope, a stage the reflections run without
    // never refuses them.
    startReflectionMeshes(device, made.value.layouts, light)
    return made.value
  })
const counting = kernelsOf(true),
  silent = kernelsOf(false)
export const createReflectionPipelines = (
  device: GPUDevice,
  statistics = false,
  light: LightAtlasFormat = WORD_LIGHT_FORMAT,
) => (statistics ? counting : silent)(device, light)
export type ReflectionPipelines = NonNullable<Awaited<ReturnType<typeof createReflectionPipelines>>>

/** The format each view's kernels were last asked for (`followReflectionLight`). */
const askedLight = new WeakMap<object, LightAtlasFormat>()

/**
 * The kernels of `vis` follow the format `wanted` the surface cache's final light is stored in: those held are for another, so the kernels of `wanted` are asked of
 * the device, off the frame, and taken once built; until then the rays' hits bind the stand-ins of the format held (`surfaceHitReads`) and find no card.
 */
export function followReflectionLight(
  vis: { reflectionPipelines: ReflectionPipelines | undefined },
  device: GPUDevice,
  statistics: boolean,
  wanted: LightAtlasFormat,
) {
  if (!vis.reflectionPipelines || vis.reflectionPipelines.light === wanted) return
  if (askedLight.get(vis) === wanted) return
  askedLight.set(vis, wanted)
  createReflectionPipelines(device, statistics, wanted).then(
    (next) => {
      if (next && askedLight.get(vis) === wanted) vis.reflectionPipelines = next
    },
    () => askedLight.delete(vis),
  )
}
