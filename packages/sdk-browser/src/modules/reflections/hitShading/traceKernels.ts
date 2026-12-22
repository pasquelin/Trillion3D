/** THE REFLECTIONS' OWN HIT SHADING KERNELS: the trace's compaction and its two lit passes over the
 *  list's shared stages (`kernels.ts`), which the bounce's hosts read whatever the trace does. */
import {
  heldMakerOf,
  NO_SCENE_MASKS,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
  type SceneMaskPrograms,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { allStarted } from '../../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { hitShadingStagesOf } from '../reflectionPipelines.ts'

/**
 * The hit shading's kernels, compiled off the frame and not waited for by the reflections' own (`ready`): the compaction, the dispatch's arguments and the unsorted hand-over, the sort by
 * material, the first pass (the module of the hardware trace that holds the hit shading, its `direct` program, over its hit group) and the second (the program that reads the cache's indirect light, over the answer's group), each of the surface `layer`,
 * made by the one builder a round of the own rays lights its hits with too (`hitShadingStagesOf`, `hardwareOwnRayKernels`).
 */
const kernelsOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, light: LightAtlasFormat, programs) => {
    const label = `Trillion3D reflection hit shading ${sceneMaskKey(programs)}`
    const { stages, kernels } = hitShadingStagesOf(device, light, programs, {
      entries: { direct: 'litDirect', finish: 'litFinish' },
      extra: [],
      reset: false,
      labels: { direct: `${label} direct`, finish: `${label} finish` },
    })
    return {
      light,
      get ready() {
        for (let at = 0; at < stages.length; at++) if (!stages[at]!.ready) return false
        return true
      },
      get pending() {
        for (let at = 0; at < stages.length; at++) if (stages[at]!.pending) return true
        return false
      },
      /** Whether every stage is compiled, each started while it is not, no image held (`allStarted`): what the reflections' hold
       *  asks (`isStarted`, #1677). */
      started: (gate: LandingGate) => allStarted(stages, gate),
      // The pipelines, read once `ready`: the object is cached with the device before the stages are compiled.
      opaque: kernels,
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
