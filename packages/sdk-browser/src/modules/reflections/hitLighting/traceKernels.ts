/** THE REFLECTIONS' OWN HIT LIGHTING KERNELS: the trace's compaction and its two lit passes over the
 *  list's shared stages (`kernels.ts`), which the bounce's hosts read whatever the trace does. */
import {
  heldMakerOf,
  NO_SCENE_MASKS,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
  type SceneMaskPrograms,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { hitLightingStagesOf } from '../reflectionPipelines.ts'

/**
 * The hit lighting's kernels, compiled off the frame and not waited for by the reflections' own (`ready`): the compaction, the dispatch's arguments and the unsorted hand-over, the sort by
 * material, the first pass (the module of the hardware trace that holds the hit lighting, its `direct` program, over its hit group) and the second (the program that reads the cache's indirect light, over the answer's group), each of the surface `layer`,
 * made by the one builder a round of the own rays lights its hits with too (`hitLightingStagesOf`, `hardwareOwnRayKernels`).
 */
const kernelsOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, light: LightAtlasFormat, programs) => {
    const label = `Trillion3D reflection hit lighting ${sceneMaskKey(programs)}`
    const { stages, kernels } = hitLightingStagesOf(device, light, programs, {
      entries: { direct: 'litDirect', finish: 'litFinish' },
      extra: [],
      reset: false,
      labels: { direct: `${label} direct`, finish: `${label} finish` },
    })
    return {
      light,
      get ready() {
        return stages.every((stage) => stage.ready)
      },
      get pending() {
        return stages.some((stage) => stage.pending)
      },
      // The pipelines, read once `ready`: the object is cached with the device before the stages are compiled.
      opaque: kernels,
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
