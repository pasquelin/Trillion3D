import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { linkHistories } from '../../gpu/core/stampOnSubmit.ts'
import { TAA_VIEW_BYTES } from './bindingsWgsl.ts'
import { createTaaResolves } from './resolve.ts'
import { loadOnlyUsage } from '../../gpu/core/loadOnlyTarget.ts'
import { createTaaHistoryTargets } from './historyTargets.ts'
import type { TaaInputs } from './inputs.ts'
import type { Velocity } from './velocity.ts'
import { createTaaFilterHistory } from './layers.ts'
import { createHistoryUpdate } from './historyUpdate.ts'
import { createHistoryResolve } from './historyResolve.ts'
import { createTaaAnalysis } from './analysis.ts'
import { analysisStepOf, type AnalysisStep, type AnalysisWork } from './levels.ts'
import { createShapeMemo, isUpscaled, sameShape, type HistoryShape } from './historyShape.ts'
import { createFrameRing, type FrameSlices } from './historyFrames.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { createStandIns } from './frameStandIns.ts'
import { createPlaceHold } from './placeHold.ts'
import { chainCompiled, chainPending, listSwapped } from '../../lighting/deferred/fullscreen.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { defaultExecution, type TaaExecution } from './waveOps.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

/** The view's uniform and the sampler every group of the pass names. */
function createViewResources(device: GPUDevice) {
  const uniform = uniformBuffer(device, 'Trillion3D TAA view v1', TAA_VIEW_BYTES)
  // Bilinear and clamped: the histories' reads and the anti-aliaser's luma reads, which must not
  // wrap across the image's edge.
  const sampler = postSamplers(device).clamped
  return { uniform, sampler }
}

/** The targets of the pass and the passes that write them (`createTargets`). */
interface Targets {
  readonly history: ReturnType<typeof createTaaHistoryTargets>
  readonly filterHistory: ReturnType<typeof createTaaFilterHistory>
  readonly resolve: ReturnType<typeof createHistoryResolve>
  readonly analysis: Awaited<ReturnType<typeof createTaaAnalysis>>
  readonly hold: ReturnType<typeof createPlaceHold>
  readonly update: ReturnType<typeof createHistoryUpdate>
  readonly drop: () => void
}

/** Remakes the targets of `targets` for a history of `shape`, the render targets' `rw × rh`, the
 *  largest a frame is drawn at, and the shading analysis's grid of `step`; the frame state `frame`
 *  follows the history. Another render size or step at the same history keeps the display's
 *  history. True when a history was reallocated — the analysis's go with its targets — and so is
 *  gone: the frames the history keeps are those of the new shape (`FrameRing`). */
function resizeTargets(
  { history, resolve, analysis, hold, update, drop }: Targets,
  frame: Velocity['frame'],
  shape: HistoryShape,
  rw: number,
  rh: number,
  step: AnalysisStep,
): boolean {
  const kept = !!history.shape && sameShape(history.shape, shape)
  if (kept && rw === analysis.width && rh === analysis.height && step === analysis.shape?.step)
    return false
  // The groups name the render-resolution targets: made again with them.
  update.regroup()
  hold.drop()
  if (!kept) {
    drop()
    history.allocate(shape)
    update.ask(!isUpscaled(shape))
    if (isUpscaled(shape)) {
      resolve.allocate(shape.displayWidth, shape.displayHeight, shape.formats.color)
      resolve.ask()
    }
    frame.ring = createFrameRing(shape.sequence)
    linkHistories(frame, frame.ring)
    frame.historyScale = shape.width / shape.displayWidth
  }
  analysis.allocate(rw, rh, {
    sequence: shape.sequence,
    field: shape.field,
    antiAlias: shape.antiAlias,
    formats: shape.formats,
    step,
  })
  return true
}

/** The targets of the pass and the passes that write them: the history's frames, their display
 *  layers, the resolve that brings a larger history down, the analysis's render-resolution targets
 *  and the history update, which `execution` runs. */
async function createTargets(
  device: GPUDevice,
  sampler: GPUSampler,
  uniform: GPUBuffer,
  frame: Velocity['frame'],
  execution: TaaExecution,
  packed: boolean,
) {
  const resolves = await createTaaResolves(device, execution, packed)
  const filterHistory = createTaaFilterHistory(device, loadOnlyUsage())
  const analysis = await createTaaAnalysis(device, sampler, uniform, packed)
  const history = createTaaHistoryTargets(device)
  const resolve = createHistoryResolve(device, uniform)
  const hold = createPlaceHold(device, uniform, sampler)
  const update = createHistoryUpdate(device, {
    resolves,
    history,
    filterHistory,
    analysis,
    resolve,
    sampler,
    uniform,
  })
  /** The size the render-resolution targets are allocated at, the uniform's analysis grid. */
  const analysisSize = [0, 0]
  const drop = () => {
    history.drop()
    hold.drop()
    update.drop()
    filterHistory.drop()
    resolve.drop()
    analysis.release()
  }
  const targets = joined({
    history,
    filterHistory,
    resolve,
    analysis,
    hold,
    update,
    drop,
    /** The size the analysis's render-resolution targets are made at. */
    get analysisSize(): readonly number[] {
      analysisSize[0] = analysis.width
      analysisSize[1] = analysis.height
      return analysisSize
    },
    /** Bytes of the targets as allocated: what a capture must count beside its own. */
    get bytes() {
      return history.bytes + filterHistory.bytes + analysis.bytes + resolve.bytes
    },
    /** Remakes the targets for a history of `shape`, the render targets' `rw × rh` and the shading
     *  analysis's grid of `step`: true when a history was reallocated (`resizeTargets`). */
    resize: (shape: HistoryShape, rw: number, rh: number, step: AnalysisStep): boolean =>
      resizeTargets(targets, frame, shape, rw, rh, step),
  })
  return targets
}

/**
 * The encoding of the pass, its uniform written first: the analysis of `inputs` drawn at `render`
 * (`[width, height]`), in the frames of `slices` (`planFrame`) — the shading rejection reading the
 * colour of the history's last frame —, through an `orthographic`
 * projection or not, then the history update, which reads it and the history, writes the frame of
 * `slices.current` and, where the history is the display's size, the half-size image when `half`,
 * as `run` executes it (the pass's `execution` by default), and the resolve where the history is
 * larger than the display, which writes the half-size image when `half`. Returns the image
 * composition reads: the written colour, half-size image and display layers — where a diagnostic
 * view is shown (`viewed`), the view's own target in place of the colour (`historyUpdate.ts`). A
 * frame whose blends carry no responsiveness, translucency, layers' motion or distortion reads the
 * `standIns`.
 */
function createTaaEncoding(
  { analysis, hold, update, history }: Pick<Targets, 'analysis' | 'hold' | 'update' | 'history'>,
  execution: TaaExecution,
  standIns: Omit<ReturnType<typeof createStandIns>, 'destroy'>,
) {
  // The analysis, the update and the resolve follow one another: one compute pass unless timed.
  const steps = new ComputeRun()
  return (
    encoder: GPUCommandEncoder,
    inputs: TaaInputs,
    render: readonly [number, number],
    slices: FrameSlices,
    orthographic = false,
    work?: AnalysisWork,
    half = false,
    run: TaaExecution = execution,
    viewed = false,
  ) => {
    if (!history.shape) throw new Error('TAA_TARGETS_MISSING')
    const layered = !!(inputs.translucency || inputs.filter)
    inputs.translucency ??= standIns.translucency
    inputs.responsive ??= standIns.responsive
    inputs.layerMotion ??= standIns.layerMotion
    inputs.distortion ??= standIns.distortion
    steps.begin(encoder)
    analysis.encode(steps, inputs, render, orthographic, slices, history.frames, work, run)
    // The bed's texels beside something else, told on the words and the vectors the analysis wrote.
    if (inputs.place && !viewed) hold.encode(steps, inputs, analysis.views, render, layered)
    const output = update.encode(steps, inputs, slices, half, run, viewed)
    steps.end()
    return output
  }
}

/** The display layers' targets: the history of the filtering blends' layers and what the resolve
 *  writes of them. */
const layersOf = ({ filterHistory, resolve }: Targets) => ({
  get bytes() {
    return filterHistory.bytes + resolve.layerBytes
  },
  /** The bytes made since last asked: what the frame's target bytes add. */
  uncounted: () => filterHistory.uncounted() + resolve.uncounted(),
  drop() {
    filterHistory.drop()
    resolve.dropLayers()
  },
})

/** The pass's `ready`: whether every program of its chain is compiled, each missing one swapped in
 *  (`listSwapped`: no frame held, its landing told `gate`), as `execution` runs it by default; a
 *  diagnostic view's (`viewed`) never waited for. The update's chain is a list it holds: no spread. */
function createChainReady(
  device: GPUDevice,
  { analysis, update }: Pick<Targets, 'analysis' | 'update'>,
  execution: TaaExecution,
) {
  return (
    gate: LandingGate,
    inputs: TaaInputs,
    slices: FrameSlices,
    work: AnalysisWork,
    half: boolean,
    run: TaaExecution = execution,
    viewed = false,
  ) => {
    // Both asked, whatever the first answers: they compile together. The analysis first, as the update's choice drops the
    // layers whose program is not compiled (`inputs.filter`).
    const { resurrects } = slices,
      reduced = !!inputs.reducedTranslucency
    // The rejection that seeks the edges of what moves replaces the plain one once it is compiled: no image waits for it.
    inputs.seeks &&= listSwapped(
      device,
      analysis.stages(work, resurrects, run, reduced, true),
      gate,
    )
    const analysed =
      inputs.seeks || listSwapped(device, analysis.stages(work, resurrects, run, reduced), gate)
    const updated = listSwapped(device, update.stages(inputs, half, run, viewed), gate)
    return analysed && updated
  }
}

/** The pass's `swapTo`: how the programs an image of an analysis asks of the history made stand,
 *  'compiled', 'refused' or 'compiling' (`drawnWork`): those of translucency drawn at the image's
 *  size, and of translucency drawn smaller too where `reduced`. */
function createSwapTo({ analysis, history }: Pick<Targets, 'analysis' | 'history'>) {
  return (work: AnalysisWork, reduced: boolean, run: TaaExecution) => {
    const { sequence } = history.shape!
    const shaped = analysis.shapeStages({ sequence, step: analysisStepOf(work) })
    for (const stage of shaped) stage?.start()
    // The chain of an image whose translucency is drawn `smaller` or not, resurrecting too where
    // the history does.
    const chainOf = (smaller: boolean) => [
      ...analysis.stages(work, false, run, smaller),
      ...(sequence.storage > 1 ? analysis.stages(work, true, run, smaller) : []),
    ]
    const chain = reduced ? [...chainOf(false), ...chainOf(true)] : chainOf(false)
    if (chainCompiled(...chain) && !chainPending(...shaped)) return 'compiled'
    return chain.some((stage) => stage?.unavailable) ? 'refused' : 'compiling'
  }
}

/** Whether the update takes the water's samples where they were read (`TaaInputs.place`): its program and the pass's that holds the bed
 *  beside something else (`placeHold.ts`) are compiled. Both asked, whatever the first answers. */
const placesOf =
  ({ hold, update }: Pick<Targets, 'hold' | 'update'>) =>
  (gate: LandingGate) => {
    const held = hold.ready(gate)
    return !!update.places(gate) && held
  }

/** The pass's members that are values or functions: the uniform, the histories' views, the shape
 *  memo, the frame inputs and state, and the encodings. */
function passMembers(
  device: GPUDevice,
  velocity: Velocity,
  execution: TaaExecution,
  packed: boolean,
  targets: Awaited<ReturnType<typeof createTargets>>,
  uniform: GPUBuffer,
  standIns: ReturnType<typeof createStandIns>,
) {
  const { analysis, hold, update, history } = targets
  return {
    uniform,
    /** Whether the pass was made with the packed history formats (`temporalHistoryPacked`). */
    packed,
    filterHistory: targets.filterHistory,
    layers: layersOf(targets),
    /** The bytes the diagnostic view's target made since last asked (`view`,
     *  `historyTargets.ts`): what the frame's target bytes add. */
    viewUncounted: history.uncounted,
    /** The shape the history of a display `width × height` is to have at the level of `knobs` and
     *  with `settings` (`historyShapeOf`), the last one asked returned while they stand. */
    wanted: createShapeMemo(device),
    /** Draft of the frame inputs, filled by `encodeTaaPass`: nothing is allocated per frame. */
    inputs: {} as TaaInputs,
    /** What the pass keeps from frame to frame on the CPU: jitter, history, motion; the velocity
     *  stage keeps the view's last image with it (`velocity.frame`). */
    frame: velocity.frame,
    resize: targets.resize,
    /** Encodes the measures taken on the scene before the translucency is composed onto it
     *  (`TaaAnalysis.measure`): the flicker luma and, where the thin geometry detection runs, the
     *  material's coverage. */
    measure: analysis.measure,
    /** Knows ahead the nearest velocity's program that also flattens a blur's motion (`TaaAnalysis.askFused`). */
    askFused: analysis.askFused,
    /** Whether that program is compiled, swapped in where it is not (`TaaAnalysis.fusedSwapped`). */
    fusedSwapped: analysis.fusedSwapped,
    /** Starts the steps that read translucency drawn smaller than the image (`TaaAnalysis.startReduced`). */
    startReduced: analysis.startReduced,
    /** Compiles them, its caller waiting for them (`TaaAnalysis.prepareReduced`). */
    prepareReduced: analysis.prepareReduced,
    /** Whether every program of the pass's chain is compiled — the analysis of `work`, the update
     *  and the resolve (`encode`'s arguments) —, each missing one swapped in, its landing told the
     *  gate: a pass whose steps read what the ones before wrote runs whole or not at all. */
    ready: createChainReady(device, targets, execution),
    /** How the programs an image of the analysis `work` asks of the history made stand, each started
     *  where it was not and none asked, no frame waiting for them: those its targets ask where they
     *  are made for its step (`shapeStages`) settled — a twin the image never runs may be refused,
     *  its ask waits for nothing —, those it runs (`stages`) as `run` executes it compiled, of a
     *  history that resurrects too where this one does, of translucency drawn smaller too where
     *  `reduced` (`chainCompiled`); else one of these the device refused for good, or compiling. The
     *  analysis an image swaps to once they are (`drawnWork`). */
    swapTo: createSwapTo(targets),
    /** Whether the update takes the water's samples where they were read (`placesOf`). */
    places: placesOf(targets),
    encode: createTaaEncoding({ analysis, hold, update, history }, execution, standIns),
    /** Releases the targets with the frame targets, history gone, until the next `resize`. */
    release: targets.drop,
  }
}

/**
 * Temporal antialiasing pass: the history's frames, each a colour and its validity at the history's size
 * (`historyTargets.ts`, `historyFrames.ts`), one read as the last image's — and, with the resurrection, another
 * as the frame a pixel may be resurrected from — and one written each frame, and, where the history is larger
 * than the display's, the resolve that brings it down to the colour composition reads (`historyResolve.ts`); and
 * the histories of the analysis (`analysis.ts`) on the grid its shading analysis runs on — the shading history of
 * each frame, the flicker measure's —, read first and written last. The histories follow the display size and the
 * level's percent, the analysis the render targets' and its grid's step (`resize`). The analysis
 * runs over the rendered size, then the history update (`historyUpdate.ts`), a compute dispatch over the history,
 * one program for every render scale (`resolveWgsl.ts`), as `execution` runs it (`waveOps.ts`): the
 * device's wave variants at their defaults where none is given.
 */
export async function createTemporalAntialiasing(
  device: GPUDevice,
  velocity: Velocity,
  execution = defaultExecution(device),
  packed = true,
) {
  const { uniform, sampler } = createViewResources(device)
  const targets = await createTargets(device, sampler, uniform, velocity.frame, execution, packed)
  const standIns = createStandIns(device)
  return joined({
    ...passMembers(device, velocity, execution, packed, targets, uniform, standIns),
    get analysisSize() {
      return targets.analysisSize
    },
    get shading() {
      return targets.analysis.shading
    },
    get historyBytes() {
      return targets.bytes
    },
    /** The shape the history was made as, none before `resize`. */
    get shape() {
      return targets.history.shape
    },
    dispose() {
      targets.drop()
      targets.resolve.dispose()
      targets.analysis.dispose()
      uniform.destroy()
      standIns.destroy()
      this.inputs = {} as TaaInputs
    },
  })
}

export type TemporalAntialiasing = Awaited<ReturnType<typeof createTemporalAntialiasing>>
