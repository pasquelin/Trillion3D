/** THE REFLECTIONS' OWN HIT LIGHTING KERNELS: the trace's compaction and its two lit passes over the
 *  list's shared stages (`kernels.ts`), which the bounce's hosts read whatever the trace does. */
import {
  heldMakerOf,
  NO_SCENE_MASKS,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
  type SceneMaskPrograms,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { startedComputeStages } from '../../../gpu/core/computeStages.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { hitLightingGroupLayouts, reflectionTraceModule } from '../reflectionPipelines.ts'
import type { LitListKernels } from '../../../lighting/rays/hit/listPasses.ts'
import {
  litCompactStages,
  litListStages,
} from '../../../lighting/reflections/hitLighting/kernels.ts'

/**
 * The hit lighting's kernels, compiled off the frame and not waited for by the reflections' own (`ready`): the compaction, the dispatch's arguments and the unsorted hand-over, the sort by
 * material, the first pass (the module of the hardware trace that holds the hit lighting, `reflectionTraceModule`'s `direct`, over its hit group) and the second (the program that reads the cache's indirect light, over the answer's group), each of the surface `layer`,
 * on the layouts of the hit lighting's passes (`hitLightingGroupLayouts`), which a round of the own rays lights its hits over too (`hardwareOwnRayKernels`).
 */
const kernelsOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, light: LightAtlasFormat, programs) => {
    const label = `Trillion3D reflection hit lighting ${sceneMaskKey(programs)}`
    const compact = litCompactStages(device, 'litCompact')
    const list = litListStages(device)
    const direct = reflectionTraceModule(device, light, programs, 'direct')
    const finish = reflectionTraceModule(device, light, programs, 'finish')
    const groups = hitLightingGroupLayouts(device, light)
    // The opaque surface's alone (`REFLECTION_LAYER_WGSL`): the front's rays stay the field's (`../trace/trace.ts`).
    const litDirect = startedComputeStages(
      device,
      `${label} direct`,
      device.createPipelineLayout({ bindGroupLayouts: groups.direct }),
      direct,
      ['litDirect'],
      { REFLECTION_LAYER: 0 },
    )
    const litFinish = startedComputeStages(
      device,
      `${label} finish`,
      device.createPipelineLayout({ bindGroupLayouts: groups.finish }),
      finish,
      ['litFinish'],
      { REFLECTION_LAYER: 0 },
    )
    const all = [compact, ...list.all, litDirect, litFinish]
    const opaque: LitListKernels = {
      get compact() {
        return compact.pipelineOf('litCompact')
      },
      list,
      get direct() {
        return litDirect.pipelineOf('litDirect')
      },
      get finish() {
        return litFinish.pipelineOf('litFinish')
      },
    }
    return {
      light,
      get ready() {
        return all.every((stage) => stage.ready)
      },
      get pending() {
        return all.some((stage) => stage.pending)
      },
      // The pipelines, read once `ready`: the object is cached with the device before the stages are compiled.
      opaque,
    }
  },
)

/** @internal The hit lighting's kernels over the graph masks `programs` the rays cut the surfaces by. */
export const hitLightingKernels = (
  device: GPUDevice,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
) => kernelsOver(device, light, programs)

/** The maker of the kernels for a format of the cache's light, as the mask hold takes it (`maskHold.use`): one function a device and format, not one an image. */
export const hitLightingMaker = heldMakerOf(kernelsOver)
