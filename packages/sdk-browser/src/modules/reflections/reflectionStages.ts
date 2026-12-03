/** THE REFLECTIONS' KERNELS, compiled once a device and followed as the surface atlas's light format moves: the
 *  trace stages (`createTraceStages`) built over the layouts of `../../lighting/rays/view/layouts.ts`, asked by
 *  the traced reflections' code (`askReflectionKernels`, its row's ask). */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { firstImageShown, trackOutcome } from '../../lighting/deferred/compileLedger.ts'
import { surfaceAtlasLightOf } from '../../lighting/surfaceAtlas/light.ts'
import { reflectionKernelsWanted } from './wanted.ts'
import { oncePerDeviceKey } from '../../gpu/core/oncePerDevice.ts'
import { WORD_LIGHT_FORMAT, type LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { hasFloat32Filterable } from '../../gpu/core/float32Filterable.ts'
import { validatedOrWhy } from '../../gpu/core/errorScope.ts'
import { shaderErrors } from '../../gpu/core/shaderModule.ts'
import { hasSubgroupsOf } from '../../gpu/core/subgroups.ts'
import { MARCH_VIRTUAL_LANES } from '../../visibility/hiz/gpu/screenMarchLanes.ts'
import { reflectionLayout } from '../../lighting/rays/view/layouts.ts'
import { reflectionTraceShader } from './trace/trace.ts'
import { traceLayouts } from '../../lighting/reflections/trace/traceBindings.ts'
import { createTraceStages } from './trace/traceEncode.ts'
import { startReflectionMeshes } from './trace/meshes.ts'
import { startMoverList } from '../../lighting/movers/moverList.ts'

/** The reflection's kernels — the tiles' classification, the trace, reuse, accumulation and filter of
 *  both surfaces — compiled once a device under one validation scope, refused with the compiler's or the device's words, with the counting of the rays
 *  (`statistics`, `reflectionStatistics`) or without it, each kept apart, and for the format the surface atlas's final light is stored in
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
    // The movers' list the accumulation reads where it traces with its history (`moverListRun`), started beside them the same way.
    startMoverList(device)
    return made.value
  })
const counting = kernelsOf(true),
  silent = kernelsOf(false)
/** @internal The trace's kernels on `device`, with the counting of the rays where `statistics`
 *  asks it, for the format `light`: what a session asks (`sessionKernels`), and the tests and the
 *  GPU rig alone besides. */
export const createReflectionPipelines = (
  device: GPUDevice,
  statistics = false,
  light: LightAtlasFormat = WORD_LIGHT_FORMAT,
) => (statistics ? counting : silent)(device, light)
export type ReflectionPipelines = NonNullable<Awaited<ReturnType<typeof createReflectionPipelines>>>

/** The trace's kernels of the session `rt` on `device`: with the counting of the rays where it
 *  counts them (`reflectionStatistics`), for the format `light` the surface atlas's final light is
 *  stored in, by default the one it is stored in now. */
const sessionKernels = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  light = surfaceAtlasLightOf(rt, device),
) => createReflectionPipelines(device, rt.setup.reflectionStatistics, light)

/** The trace's kernels of the session `rt` made on `device` by its preparation, beside the depth
 *  pyramid they march (`prepareReflectionKernels`, which awaits them): its first image finds them
 *  made; a device that cannot make them rejects them (`WEBGPU_REFLECTIONS_UNAVAILABLE`), and the
 *  preparation, refused, refuses the scene. */
export async function makeReflectionKernels(rt: WebgpuPagesRuntime, device: GPUDevice) {
  rt.vis.reflectionPipelines = await sessionKernels(rt, device)
}

/** The name the kernels' compile is tracked under on the compile ledger. */
const KERNELS_LABEL = 'Trillion3D reflection trace kernels'

/** The sessions' visibility states whose kernels were asked (`askReflectionKernels`), each until
 *  they landed or were refused. */
const kernelsAsked = new WeakSet<object>()

/** The format of the surface atlas's final light each session's kernels were refused for
 *  (`askReflectionKernels`): not asked again for it — a device that cannot run the trace refuses it
 *  at every ask — until the format moves or the module starts again (`forgetRefusedKernels`). */
const kernelsRefused = new WeakMap<object, LightAtlasFormat>()

/** @internal Whether the kernels of the session whose visibility state is `vis` were refused for the format
 *  `light` (`kernelsRefused`): not asked again for it. */
export const kernelsRefusedFor = (vis: object, light: LightAtlasFormat) =>
  kernelsRefused.get(vis) === light

/** The count of each session's starts of the module past the first (`forgetRefusedKernels`): a
 *  refusal of kernels asked before the last start lands stale. */
const kernelsStarts = new WeakMap<object, number>()

/** What a session is told of the trace's kernels its device refused, once each refusal
 *  (`rt.diag`): its images trace nothing meanwhile. */
const KERNELS_REFUSED = 'reflection-kernels-refused'

/**
 * The trace's kernels of the session `rt` asked of `device` where it holds none
 * (`vis.reflectionPipelines`) and its image would trace the reflections (`reflectionKernelsWanted`): the traced reflections' row's ask (`PassSlotCode.ask`), at each frame's
 * entry once their code arrived and at the preparation's end — where the preparation did not make
 * them (`makeReflectionKernels`): the module turned on, or its code arrived, after the depth
 * pyramid was made. Asked before the session's first image,
 * the frames wait for them (`trackOutcome`, held) — the preparation's end waits, so its first image traces
 * as when the preparation made them —; after it, the image draws on as with the module off (its
 * settings read `reflectionQuality: 'off'` until they landed, `reflectionsTraceReady`), the compile a
 * program swapped in (`trackSwapped`), and its landing, told once, draws the view again, traced
 * (`CAUSE.programLanded`). A refusal (`WEBGPU_REFLECTIONS_UNAVAILABLE`, a device that cannot run the
 * trace) after the preparation leaves the view staged and traced by none, told once (`rt.diag`), and
 * is kept (`kernelsRefused`): no ask compiles them again until the format of the surface atlas's
 * final light moves or the module starts again.
 */
export function askReflectionKernels(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { vis } = rt
  if (vis.reflectionPipelines || kernelsAsked.has(vis) || !reflectionKernelsWanted(rt)) return
  const light = surfaceAtlasLightOf(rt, device)
  if (kernelsRefusedFor(vis, light)) return
  kernelsAsked.add(vis)
  const swapped = firstImageShown(device)
  // The compile itself on the ledger as asked now, its taking and its refusal apart: a refusal is
  // no landing (`trackOutcome`).
  trackOutcome(
    device,
    sessionKernels(rt, device, light),
    'whileLoading',
    KERNELS_LABEL,
    (made) => {
      kernelsRefused.delete(vis)
      vis.reflectionPipelines ??= made
      if (swapped) rt.run.gate.resourcesChanged(CAUSE.programLanded)
    },
    kernelsRefusal(rt, light),
  )
}

/** @internal What the refusal of the kernels of the session `rt` asked now for the format `light`
 *  does once it lands: the ask over, the refusal kept (`kernelsRefused`) and told once (`rt.diag`)
 *  — unless the module started again meanwhile (`forgetRefusedKernels`): stale, it is ignored, so
 *  the start asks them again and tells its own refusal. */
export function kernelsRefusal(
  rt: Pick<WebgpuPagesRuntime, 'vis' | 'diag'>,
  light: LightAtlasFormat,
) {
  const { vis } = rt
  const start = kernelsStarts.get(vis) ?? 0
  return (error: unknown) => {
    kernelsAsked.delete(vis)
    if ((kernelsStarts.get(vis) ?? 0) !== start) return
    kernelsRefused.set(vis, light)
    rt.diag.diagnosticFailure(KERNELS_REFUSED, error)
  }
}

/** The format each session's kernels were last asked for, while it is another than the one held
 *  (`followReflectionLight`): one refused stays, so it is not asked again until the format moves. */
const askedLight = new WeakMap<object, LightAtlasFormat>()

/** The refusals of the kernels of the session whose visibility state is `vis` forgotten — the traced
 *  reflections module's stop (`releaseReflections`) —, those still in flight made stale
 *  (`kernelsRefusal`): its next start asks them again. */
export function forgetRefusedKernels(vis: object) {
  kernelsRefused.delete(vis)
  askedLight.delete(vis)
  kernelsStarts.set(vis, (kernelsStarts.get(vis) ?? 0) + 1)
}

/**
 * The kernels of the session `rt` follow the format the surface atlas's final light is stored in (`wanted`): those held are for another, so the kernels of `wanted`
 * are asked of `device`, off the frame, and taken once built; until then the rays' hits bind the stand-ins of the format held (`surfaceHitReads`) and find no imprint.
 * On the compile ledger meanwhile as `askReflectionKernels` puts them: before the session's first image the frames wait for them, after it
 * no frame does, a page's read does (`trackSwapped`), and their taking draws the view again (`CAUSE.programLanded`), a still one too; before
 * it, the first image is drawn with them, and nothing is told.
 * A refusal is told once (`rt.diag`) and kept: the kernels of that format are not asked again until the format moves.
 */
export function followReflectionLight(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { vis } = rt
  const wanted = surfaceAtlasLightOf(rt, device)
  if (!vis.reflectionPipelines) return
  if (vis.reflectionPipelines.light === wanted) return void askedLight.delete(vis)
  if (askedLight.get(vis) === wanted) return
  askedLight.set(vis, wanted)
  const swapped = firstImageShown(device)
  trackOutcome(
    device,
    sessionKernels(rt, device, wanted),
    'whileLoading',
    KERNELS_LABEL,
    (next) => {
      if (askedLight.get(vis) !== wanted) return
      vis.reflectionPipelines = next
      if (swapped) rt.run.gate.resourcesChanged(CAUSE.programLanded)
    },
    (error: unknown) => rt.diag.diagnosticFailure(KERNELS_REFUSED, error),
  )
}
