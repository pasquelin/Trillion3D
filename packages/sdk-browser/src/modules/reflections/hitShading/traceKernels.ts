/** THE REFLECTIONS' OWN HIT SHADING KERNELS: the trace's compaction and its two lit passes over the
 *  list's shared stages (`kernels.ts`), which the bounce's hosts read whatever the trace does. */
import {
  heldMakerOf,
  NO_SCENE_MASKS,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
  type SceneMaskPrograms,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { allSwapped, startedComputeStages } from '../../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { reflectionHitLayout, reflectionLayout } from '../../../lighting/rays/view/layouts.ts'
import { reflectionTraceModule } from '../reflectionPipelines.ts'
import {
  hardwareFinishLayout,
  hardwareFinishSceneLayout,
  hardwareLitLayout,
  hardwareMaskedTraceLayout,
} from '../../../lighting/reflections/trace/traceBindings.ts'
import type { LitListKernels } from '../../../lighting/rays/hit/listPasses.ts'
import {
  litCompactLayout,
  litCompactModule,
  litListStages,
} from '../../../lighting/reflections/hitShading/kernels.ts'

/** The reflections' compaction (`litCompact`): its code and layout never change, a device compiles it once. */
const reflectionCompact = oncePerDevice((device: GPUDevice) =>
  startedComputeStages(
    device,
    'Trillion3D reflection hit shading compaction',
    device.createPipelineLayout({ bindGroupLayouts: [litCompactLayout(device)] }),
    litCompactModule(device),
    ['litCompact'],
  ),
)

/**
 * The hit shading's kernels, compiled off the frame and not waited for by the reflections' own (`ready`): the compaction, the dispatch's arguments and the unsorted hand-over, the sort by
 * material, the first pass (the module of the hardware trace that holds the hit shading, `reflectionTraceModule`'s `direct`, over its hit group) and the second (the program that reads the cache's indirect light, over the answer's group), each of the surface `layer`.
 */
const kernelsOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, light: LightAtlasFormat, programs) => {
    const label = `Trillion3D reflection hit shading ${sceneMaskKey(programs)}`
    const compact = reflectionCompact(device)
    const list = litListStages(device)
    const direct = reflectionTraceModule(device, light, programs, 'direct')
    const finish = reflectionTraceModule(device, light, programs, 'finish')
    // The opaque surface's alone (`REFLECTION_LAYER_WGSL`): the front's rays stay the field's (`../trace/trace.ts`).
    const litDirect = startedComputeStages(
      device,
      `${label} direct`,
      device.createPipelineLayout({
        bindGroupLayouts: [
          hardwareLitLayout(device),
          reflectionHitLayout(device),
          hardwareMaskedTraceLayout(device),
        ],
      }),
      direct,
      ['litDirect'],
      { REFLECTION_LAYER: 0 },
    )
    const litFinish = startedComputeStages(
      device,
      `${label} finish`,
      device.createPipelineLayout({
        bindGroupLayouts: [
          hardwareFinishLayout(device, light),
          reflectionLayout(device),
          hardwareFinishSceneLayout(device),
        ],
      }),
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
        for (let at = 0; at < all.length; at++) if (!all[at]!.ready) return false
        return true
      },
      get pending() {
        for (let at = 0; at < all.length; at++) if (all[at]!.pending) return true
        return false
      },
      /** Whether every stage is compiled, each swapped in while it is not (`allSwapped`): what the hold asks (`isSwapped`). */
      swapped: (gate: LandingGate) => allSwapped(all, gate),
      // The pipelines, read once `ready`: the object is cached with the device before the stages are compiled.
      opaque,
    }
  },
)

/** @internal The hit shading's kernels over the graph masks `programs` the rays cut the surfaces by. */
export const hitShadingKernels = (
  device: GPUDevice,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
) => kernelsOver(device, light, programs)

/** The maker of the kernels for a format of the cache's light, as the mask hold takes it (`maskHold.use`): one function a device and format, not one an image. */
export const hitShadingMaker = heldMakerOf(kernelsOver)
