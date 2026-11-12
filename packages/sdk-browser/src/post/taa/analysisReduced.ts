// The analysis's steps that read translucency drawn smaller than the image (`analysis.ts`,
// `stagesOf`): started ahead of the first image that binds them, or compiled for a caller that waits
// for them — the first layers a session gains, before they join targets drawn smaller
// (`prepareTaaReduced`, `reducedReach.ts`).
import { variantOf, type createAnalysisPipelines } from './analysisPipelines.ts'
import type { TaaExecution } from './waveOps.ts'

/** The analysis's pipelines (`createAnalysisPipelines`). */
type Pipelines = Awaited<ReturnType<typeof createAnalysisPipelines>>

/** The steps that read translucency drawn smaller than the image (`reduced`), as `run` executes
 *  them, of a history that resurrects where `resurrects`, the thin geometry's relaxation where its
 *  detection runs (`thin`, `stagesOf`). */
function reducedSteps(programs: Pipelines, run: TaaExecution, resurrects: boolean, thin: boolean) {
  const variant = variantOf(run)
  return [
    ...(thin ? [programs.reduced('relaxation', false, variant)] : []),
    programs.reduced('reject', false, variant),
    ...(resurrects ? [programs.reduced('reject', true, variant)] : []),
  ]
}

/** The analysis's `startReduced`, which keeps what was started ahead, one bit an execution, whether
 *  the thin geometry detection runs and whether its history resurrects, as `createFusedAsk` does;
 *  and its `prepareReduced`. */
export function createReduced(programs: Pipelines) {
  let startedReduced = 0
  return {
    /** Starts the compile of the steps (`reducedSteps`): what the first image of a scene whose
     *  layers are drawn apart binds, compiled ahead of it, and nothing it does not. */
    startReduced: (run: TaaExecution, resurrects: boolean, thin: boolean) => {
      const asked = 1 << (4 * variantOf(run) + 2 * Number(thin) + Number(resurrects))
      if (startedReduced & asked) return
      startedReduced |= asked
      for (const step of reducedSteps(programs, run, resurrects, thin)) step.start()
    },
    /** Compiles the same steps, its caller waiting for them, no frame: the first layers a session
     *  gains wait for them before they join targets smaller than the image (`prepareTaaReduced`). */
    prepareReduced: (run: TaaExecution, resurrects: boolean, thin: boolean) =>
      Promise.all(reducedSteps(programs, run, resurrects, thin).map((step) => step.prepare())),
  }
}
