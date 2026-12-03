import { startedComputeStages, type ComputeStages } from '../../../gpu/core/computeStages.ts'
import { sceneMaskKey, type SceneMaskPrograms } from './sceneMaskPrograms.ts'

/**
 * The stage of each set of graph masks a ray traced kernel is cut by, started once and kept for the programs it was asked for: one set
 * swapped in (`ComputeStages.swapped`), which the mask hold asks (`isSwapped`) — the session's first image waits for it; after it no frame
 * is held, a page's read waits for it and its landing draws a view at rest again. Its pipeline is read once it is `ready`
 * (`pipelineOf(entry)`).
 */
export function sceneMaskStageOf<E extends string>(
  device: GPUDevice,
  layouts: () => GPUBindGroupLayout[],
  programOf: (programs: SceneMaskPrograms) => string,
  entry: E,
  label: string,
) {
  const stages = new WeakMap<SceneMaskPrograms, ComputeStages<E>>()
  return (programs: SceneMaskPrograms) => {
    let stage = stages.get(programs)
    if (!stage) {
      const named = `${label} ${sceneMaskKey(programs)}`
      stage = startedComputeStages(
        device,
        named,
        device.createPipelineLayout({ bindGroupLayouts: layouts() }),
        device.createShaderModule({ label: named, code: programOf(programs) }),
        [entry],
      )
      stages.set(programs, stage)
    }
    return stage
  }
}
