import { startedComputeStage } from '../../../gpu/core/computeStages.ts'
import { sceneMaskKey, type SceneMaskPrograms } from './sceneMaskPrograms.ts'

/** The stage of each set of graph masks a ray traced kernel is cut by, started once and kept for the programs it was asked for. */
export function sceneMaskStageOf(
  device: GPUDevice,
  layouts: () => GPUBindGroupLayout[],
  programOf: (programs: SceneMaskPrograms) => string,
  entry: string,
  label: string,
) {
  const stages = new WeakMap<SceneMaskPrograms, ReturnType<typeof startedComputeStage>>()
  return (programs: SceneMaskPrograms) => {
    let stage = stages.get(programs)
    if (!stage) {
      stage = startedComputeStage(
        device,
        layouts(),
        programOf(programs),
        entry,
        `${label} ${sceneMaskKey(programs)}`,
      )
      stages.set(programs, stage)
    }
    return stage
  }
}
