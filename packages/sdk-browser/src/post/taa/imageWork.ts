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
import type { TemporalAntialiasing } from './temporalAntialiasing.ts'
import { executionOf } from './waveOps.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'

/** `make` applied to an analysis once (`entryOf`): the same analysis gives the same object, so
 *  that an image allocates none. */
const madeOnce = (make: (work: AnalysisWork) => AnalysisWork) => {
  const made = new WeakMap<AnalysisWork, AnalysisWork>()
  return (work: AnalysisWork) => entryOf(made, work, make)
}

/** The analyses of a level without the flicker measure: a flicker period of 0 runs none. */
const flickerlessOf = madeOnce((work) => ({ ...work, flicker: false }))

/** The same analysis on the grid of the other step (`analysisStepOf`): the thin geometry detection
 *  turned over. */
const otherStepOf = madeOnce((work) => ({ ...work, thin: !work.thin }))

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

/**
 * The analysis an image of `temporal` draws of the one `asked`: it, where the pass's targets hold its
 * grid's step (`analysisStepOf`) or are not made, or once the programs it runs on that grid are
 * compiled for the history they hold (`TemporalAntialiasing.swapTo`: started, no frame waiting for
 * them); else the same analysis on the step the targets hold (`otherStepOf`), a whole image of its
 * own, the swap to come while they compile (`TaaFrameState.swapPending`) — never where the device
 * refused one for good. So a step changed at run time — the thin geometry detection turned on or
 * off, an analysis view entered or left — holds no image: the targets are made again for it at the
 * image its programs are ready, the history starting again there.
 */
export function drawnWork(
  rt: WebgpuPagesRuntime,
  temporal: TemporalAntialiasing,
  asked: AnalysisWork,
): AnalysisWork {
  const { frame } = temporal
  frame.swapPending = false
  if (!temporal.shape || temporal.shading.step === analysisStepOf(asked)) return asked
  const swap = swapOf(rt, temporal, asked)
  if (swap === 'compiled') return asked
  frame.swapPending = swap === 'compiling'
  return otherStepOf(asked)
}

/** The last swap each pass was told of (`TemporalAntialiasing.swapTo`), kept in place. */
const swaps = new WeakMap<
  TemporalAntialiasing,
  { work: AnalysisWork; reduced: boolean; resurrects: boolean; frame: number; verdict: Swap }
>()
type Swap = ReturnType<TemporalAntialiasing['swapTo']>

/** How the swap of `temporal` to the analysis `asked` stands (`swapTo`): told once an image — the
 *  image's measure before translucency and its pass draw the same —, and never again once the
 *  device refused it for good: no image builds its programs' lists twice, nor for ever. The
 *  programs depend on the analysis, the history's resurrection and the translucency targets: made
 *  smaller than the image (`TranslucencyTargets.reduced`), any image may compose its layers
 *  smaller, which it knows only once it composed them, after the swap is decided, so the swap waits
 *  for the programs of both sizes. A change of any is told again. */
function swapOf(rt: WebgpuPagesRuntime, temporal: TemporalAntialiasing, asked: AnalysisWork) {
  const reduced = !!rt.gpu.translucency?.reduced,
    resurrects = (temporal.shape?.sequence.storage ?? 1) > 1,
    at = rt.run.frame
  let last = swaps.get(temporal)
  const told = last?.work === asked && last.reduced === reduced && last.resurrects === resurrects
  if (told && (last!.frame === at || last!.verdict === 'refused')) return last!.verdict
  if (!last)
    swaps.set(
      temporal,
      (last = { work: asked, reduced, resurrects, frame: at, verdict: 'compiling' }),
    )
  last.verdict = temporal.swapTo(asked, reduced, executionOf(rt, rt.gpu.device!))
  last.work = asked
  last.reduced = reduced
  last.resurrects = resurrects
  last.frame = at
  return last.verdict
}

/** The settings `analysisStepMade` reads, resolved in place. */
const asked = {} as TemporalValues

/** The step of the analysis grid the targets of `temporal` at `level` are made for: the one the next
 *  image draws (`drawnWork`) of the analysis it asks — its level's, the world's settings', its
 *  view's (`workOf`) —, so that it neither makes them again nor waits for its programs. */
export function analysisStepMade(
  rt: WebgpuPagesRuntime,
  temporal: TemporalAntialiasing,
  level: TemporalAntialiasingLevel,
): AnalysisStep {
  resolveSettingsStamped(TEMPORAL_RULES, rt.context, asked)
  const work = workOf(taaKnobs(level, asked), taaViewCode(rt.run.diagnostic), asked)
  return analysisStepOf(drawnWork(rt, temporal, work))
}
