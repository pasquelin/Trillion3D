import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { taaViewCode } from '../../visibility/shader/shadeMode.ts'
import {
  FULL_ANALYSIS,
  analysisStepOf,
  taaKnobs,
  type AnalysisStep,
  type AnalysisWork,
} from './levels.ts'
import { FIRST_ANALYSIS_VIEW } from './rejectionShared.ts'
import { resolveSettingsStamped } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  TEMPORAL_RULES,
  type TemporalValues,
} from '../../../../sdk-core/src/contracts/temporalOptions.ts'
import type { TemporalAntialiasingLevel } from '../../../../sdk-core/src/contracts/compilerAbi.ts'

/** The analyses of a level without the flicker measure, made once for each: a flicker period of 0
 *  runs none. */
const withoutFlicker = new WeakMap<AnalysisWork, AnalysisWork>()
const flickerlessOf = (work: AnalysisWork) => {
  let made = withoutFlicker.get(work)
  if (!made) withoutFlicker.set(work, (made = { ...work, flicker: false }))
  return made
}

/** The analysis the level's `knobs` and the pass's `settings` ask of an image of view `viewCode`. */
export function workOf(
  knobs: ReturnType<typeof taaKnobs>,
  viewCode: number,
  settings: TemporalValues,
): AnalysisWork {
  const shown = viewCode >= FIRST_ANALYSIS_VIEW
  const work = shown ? FULL_ANALYSIS : settings.temporalThinGeometry ? knobs.thinWork : knobs.work
  return !shown && settings.temporalFlickeringPeriod === 0 ? flickerlessOf(work) : work
}

/** The settings `analysisStepAsked` reads, resolved in place. */
const asked = {} as TemporalValues

/** The step of the analysis grid the next image of a pass at `level` asks — its level's, the
 *  world's settings', its view's (`workOf`) —: what its targets and programs are made for before it
 *  is drawn, so that it neither makes them again nor waits for them. */
export function analysisStepAsked(
  rt: WebgpuPagesRuntime,
  level: TemporalAntialiasingLevel,
): AnalysisStep {
  resolveSettingsStamped(TEMPORAL_RULES, rt.context, asked)
  return analysisStepOf(workOf(taaKnobs(level, asked), taaViewCode(rt.run.diagnostic), asked))
}
