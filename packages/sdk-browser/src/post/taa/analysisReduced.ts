// The analysis's steps that read translucency drawn smaller than the image (`analysis.ts`,
// `stagesOf`): started ahead of the first image that binds them, or compiled for a caller that waits
// for them — the first layers a session gains, before they join targets drawn smaller
// (`prepareTaaReduced`, `reducedReach.ts`) —, on the grid step the analysis's targets are made for,
// none before they are made.
import { variantOf, type createAnalysisPipelines } from './analysisPipelines.ts'
import type { createAnalysisTargets } from './analysisTargets.ts'
import type { AnalysisStep } from './levels.ts'
import type { TaaExecution } from './waveOps.ts'

/** The analysis's pipelines (`createAnalysisPipelines`). */
type Pipelines = Awaited<ReturnType<typeof createAnalysisPipelines>>

/** What the steps read of the analysis's targets: the shape they were made for, none before. */
type ShapedTargets = Pick<ReturnType<typeof createAnalysisTargets>, 'shape'>

/** The steps that read translucency drawn smaller than the image (`reduced`), as `run` executes
 *  them, of a history that resurrects where `resurrects`, on the grid of `step`: the thin geometry's
 *  relaxation where its detection runs, on the render texels alone (`analysisStepOf`, `stagesOf`). */
function reducedSteps(
  programs: Pipelines,
  run: TaaExecution,
  resurrects: boolean,
  step: AnalysisStep,
) {
  const variant = variantOf(run)
  return [
    ...(step === 1 ? [programs.reduced('relaxation', false, variant, step)] : []),
    programs.reduced('reject', false, variant, step),
    ...(resurrects ? [programs.reduced('reject', true, variant, step)] : []),
  ]
}

/** The analysis's `startReduced`, which keeps what was started ahead, one bit an execution, whether
 *  its history resurrects and the step of the grid `targets` are made for, as `createFusedAsk` does;
 *  and its `prepareReduced`. Neither does anything before the targets are made (`shape`), their step
 *  not known until then. */
export function createReduced(programs: Pipelines, targets: ShapedTargets) {
  let startedReduced = 0
  return {
    /** Starts the compile of the steps (`reducedSteps`): what the first image of a scene whose
     *  layers are drawn apart binds, compiled ahead of it under the very key that image asks
     *  (`stagesOf`), and nothing it does not. */
    startReduced: (run: TaaExecution, resurrects: boolean) => {
      const step = targets.shape?.step
      if (!step) return
      const asked = 1 << (4 * variantOf(run) + 2 * Number(resurrects) + step - 1)
      if (startedReduced & asked) return
      startedReduced |= asked
      for (const stage of reducedSteps(programs, run, resurrects, step)) stage.start()
    },
    /** Compiles the same steps, its caller waiting for them, no frame: the first layers a session
     *  gains wait for them before they join targets smaller than the image (`prepareTaaReduced`). */
    prepareReduced: (run: TaaExecution, resurrects: boolean) => {
      const step = targets.shape?.step
      const steps = step ? reducedSteps(programs, run, resurrects, step) : []
      return Promise.all(steps.map((stage) => stage.prepare()))
    },
  }
}
