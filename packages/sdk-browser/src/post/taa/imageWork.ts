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

/** The analyses of a level with the flicker measure, whose words an analysis view shows: the
 *  level's own where it runs it. */
const measuredOf = madeOnce((work) => (work.flicker ? work : { ...work, flicker: true }))

/** The same analysis on the grid of the other step (`analysisStepOf`): the thin geometry detection
 *  turned over. */
const otherStepOf = madeOnce((work) => ({ ...work, thin: !work.thin }))

/** The analysis view of the thin geometry detection (`taa-thin`), which runs it. */
const THIN_VIEW = FIRST_ANALYSIS_VIEW + 4

/** The analysis the level's `knobs` and the pass's `settings` ask of an image of view `viewCode`.
 *  An analysis view runs the level's own, on its grid, with the flicker measure, whose words it
 *  shows — what the grid decides for the page's image —; the thin geometry's view, every pass. */
export function workOf(
  knobs: ReturnType<typeof taaKnobs>,
  viewCode: number,
  settings: TemporalValues,
): AnalysisWork {
  const shown = viewCode >= FIRST_ANALYSIS_VIEW
  const work = settings.temporalThinGeometry ? knobs.thinWork : knobs.work
  if (shown) return viewCode === THIN_VIEW ? FULL_ANALYSIS : measuredOf(work)
  return settings.temporalFlickeringPeriod === 0 ? flickerlessOf(work) : work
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
  const swap = swapsStep(temporal, asked) ? swapOf(rt, temporal, asked) : undefined
  temporal.frame.swapPending = swap === 'compiling'
  return workAt(asked, swap)
}

/** Whether an image of `temporal` swaps the step of its targets to draw `asked`: they are made, for
 *  the other step of the grid (`analysisStepOf`). */
const swapsStep = (temporal: TemporalAntialiasing, asked: AnalysisWork) =>
  !!temporal.shape && temporal.shading.step !== analysisStepOf(asked)

/** The analysis an image draws of `asked` where the swap to its step stands at `swap`, none where
 *  it makes none (`swapsStep`): it, but on the step the targets hold (`otherStepOf`) while the swap
 *  is to come or refused. */
const workAt = (asked: AnalysisWork, swap: Swap | undefined) =>
  !swap || swap === 'compiled' ? asked : otherStepOf(asked)

/** The last swap each pass was told of (`TemporalAntialiasing.swapTo`), kept in place. */
const swaps = new WeakMap<
  TemporalAntialiasing,
  { work: AnalysisWork; reduced: boolean; resurrects: boolean; frame: number; verdict: Swap }
>()
type Swap = ReturnType<TemporalAntialiasing['swapTo']>

/** What the programs of a swap depend on beside its analysis (`swapOf`): whether the translucency
 *  targets are made smaller than the image, and whether the history of `temporal` resurrects. */
const reducedOf = (rt: WebgpuPagesRuntime) => !!rt.gpu.translucency?.reduced
const resurrectsOf = (temporal: TemporalAntialiasing) => (temporal.shape?.sequence.storage ?? 1) > 1

/** The swap of `temporal` to `asked` as an image was last told it (`swapOf`), where it was told of
 *  the programs it asks now (`reducedOf`, `resurrectsOf`); none else. */
function toldSwap(rt: WebgpuPagesRuntime, temporal: TemporalAntialiasing, asked: AnalysisWork) {
  const last = swaps.get(temporal)
  return last?.work === asked &&
    last.reduced === reducedOf(rt) &&
    last.resurrects === resurrectsOf(temporal)
    ? last
    : undefined
}

/** How the swap of `temporal` to the analysis `asked` stands (`swapTo`): told once an image — the
 *  image's measure before translucency and its pass draw the same —, and never again once the
 *  device refused it for good: no image builds its programs' lists twice, nor for ever. The
 *  programs depend on the analysis, the history's resurrection and the translucency targets: made
 *  smaller than the image (`TranslucencyTargets.reduced`), any image may compose its layers
 *  smaller, which it knows only once it composed them, after the swap is decided, so the swap waits
 *  for the programs of both sizes. A change of any is told again. */
function swapOf(rt: WebgpuPagesRuntime, temporal: TemporalAntialiasing, asked: AnalysisWork) {
  const at = rt.run.frame,
    told = toldSwap(rt, temporal, asked)
  if (told && (told.frame === at || told.verdict === 'refused')) return told.verdict
  let last = swaps.get(temporal)
  if (!last)
    swaps.set(
      temporal,
      (last = { work: asked, reduced: false, resurrects: false, frame: at, verdict: 'compiling' }),
    )
  const reduced = reducedOf(rt)
  last.verdict = temporal.swapTo(asked, reduced, executionOf(rt, rt.gpu.device!))
  last.work = asked
  last.reduced = reduced
  last.resurrects = resurrectsOf(temporal)
  last.frame = at
  return last.verdict
}

/** The settings `askedWorkOf` reads, resolved in place. */
const asked = {} as TemporalValues

/** The analysis the next image of a pass at `level` asks: its level's, the world's settings', its
 *  view's (`workOf`). */
function askedWorkOf(rt: WebgpuPagesRuntime, level: TemporalAntialiasingLevel) {
  resolveSettingsStamped(TEMPORAL_RULES, rt.context, asked)
  return workOf(taaKnobs(level, asked), taaViewCode(rt.run.diagnostic), asked)
}

/** The step of the analysis grid the targets of `temporal` at `level` are made for: the one the next
 *  image draws (`drawnWork`) of the analysis it asks (`askedWorkOf`), so that it neither makes them
 *  again nor waits for its programs. */
export function analysisStepMade(
  rt: WebgpuPagesRuntime,
  temporal: TemporalAntialiasing,
  level: TemporalAntialiasingLevel,
): AnalysisStep {
  return analysisStepOf(drawnWork(rt, temporal, askedWorkOf(rt, level)))
}

/** `analysisStepMade` read, nothing written nor started: the swap as an image was last told it
 *  (`toldSwap`), still to come where none was — the targets take another step only once an image
 *  or their making is told its programs are compiled. What a count of their bytes reads
 *  (`frameMadeBytes`): a count tells no swap. */
export function analysisStepRead(
  rt: WebgpuPagesRuntime,
  temporal: TemporalAntialiasing,
  level: TemporalAntialiasingLevel,
): AnalysisStep {
  const work = askedWorkOf(rt, level)
  const swap = swapsStep(temporal, work)
    ? (toldSwap(rt, temporal, work)?.verdict ?? 'compiling')
    : undefined
  return analysisStepOf(workAt(work, swap))
}
