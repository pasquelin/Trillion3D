import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { FULL_ANALYSIS, analysisStepOf, type AnalysisStep, type AnalysisWork } from './levels.ts'
import type { TaaInputs } from './inputs.ts'
import { createAnalysisGroups } from './analysisGroups.ts'
import { createAnalysisLayouts, fusedVelocityFits } from './analysisLayouts.ts'
import {
  DISPATCHES,
  FUSED_TILE,
  LESSER,
  createAnalysisPipelines,
  variantOf,
} from './analysisPipelines.ts'
import type { FrameSlices } from './historyFrames.ts'
import type { HistoryFrame } from './historyTargets.ts'
import type { TaaExecution } from './waveOps.ts'
import {
  createAnalysisTargets,
  gridSideOf,
  type AnalysisShape,
  type AnalysisTargetViews,
} from './analysisTargets.ts'
import { historyFormatsOf } from './historyShape.ts'
import { MEASURE_BINDINGS, MEASURE_TILE, MEASURE_VIEW_BYTES } from './flickerLumaWgsl.ts'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { namedEntries } from '../../gpu/core/computeBindings.ts'
import {
  TAA_MEASURE_FLICKERING_LUMA_PASS,
  TAA_MEASURE_THIN_COVERAGE_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import type { AnalysisLayouts } from './analysisLayouts.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'
import type { BlurVariant } from '../../modules/effects/motionBlur/engine.ts'
import { createReduced } from './analysisReduced.ts'
import {
  askedWhileLoading,
  programSwapped,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import type { ComputeStage } from '../../gpu/core/computeStages.ts'

/** The analysis's pipelines (`createAnalysisPipelines`). */
type Pipelines = Awaited<ReturnType<typeof createAnalysisPipelines>>
type AnalysisGroups = ReturnType<typeof createAnalysisGroups>
type AnalysisTargets = ReturnType<typeof createAnalysisTargets>

/** The nearest velocity's pipeline and group when it flattens the motion blur's motion too. */
type FusedDispatch = { pipeline: GPUComputePipeline; group: GPUBindGroup }
/** The dispatches of `DISPATCHES` the `work` runs, each with its place `at` among them — its
 *  group's among the groups of an image (`createAnalysisGroups`) — and its program: the one of
 *  `stages` for a history that `resurrects` where it does, as `run` executes it (`variantOf`): the 16-bit ones of
 *  the shading rejection and the anti-aliaser where it asks them and the device has them, the
 *  rejection's wave ones where the wave is the tile's width; the shading rejection's on the grid of
 *  the work's step (`analysisStepOf`: `fine` on the render texels); the translucency's steps are those of `reduced` where the layers were
 *  drawn smaller than the image, the rejection's the one that `seeks` the edges of what moves where the image asks it. */
function* stagesOf(
  programs: Pipelines,
  work: AnalysisWork,
  resurrects: boolean,
  run: TaaExecution,
  reduced: boolean,
  seeks: boolean,
) {
  const step = analysisStepOf(work),
    asked = variantOf(run)
  for (const [at, dispatch] of DISPATCHES.entries()) {
    const { name } = dispatch
    if ((name === 'thin' || name === 'relaxation') && !work.thin) continue
    // A twin whose pipeline a driver refused runs the one that does what it does with less, as a
    // family's twin left out does (`variants`): the chain never waits for one that does not land.
    let variant = asked,
      stage = stageAt(programs, at, resurrects, variant, step, reduced, seeks)
    while (variant && stage.refused) {
      variant = LESSER[variant]!
      stage = stageAt(programs, at, resurrects, variant, step, reduced, seeks)
    }
    yield { at, dispatch, stage }
  }
}

/** The program of the dispatch `at` of `DISPATCHES` (`stagesOf`) of the `variant` for a history that
 *  `resurrects` or not, the shading rejection's on the grid of `step`: the steps that read the
 *  translucency read the smaller layers through their own programs where `reduced`
 *  (`reducedStagesOf`), the shading rejection on the render texels its own (`fine`), and the one that `seeks`. */
function stageAt(
  { stages, reduced: reducedStage, fine }: Pipelines,
  at: number,
  resurrects: boolean,
  variant: number,
  step: AnalysisStep,
  reduced: boolean,
  seeks: boolean,
) {
  const { name } = DISPATCHES[at]!
  return (reduced && name === 'relaxation') || ((reduced || seeks) && name === 'reject')
    ? reducedStage(name, resurrects, variant, step, reduced, seeks)
    : name === 'reject' && step === 1
      ? fine.of(resurrects, variant)
      : stages[at]![Number(resurrects)][variant]!
}

/** The dispatches of the analysis over `render` texels — the shading rejection over its grid's
 *  (`gridSideOf`) —, each in its compute pass of `DISPATCHES`, each over its group of `set` at its
 *  place (`stagesOf` for the programs); the nearest velocity's pipeline is `fused`, the one that
 *  flattens the motion blur's motion, where it is given. */
function dispatchAnalysis(
  steps: ComputeRun,
  programs: Pipelines,
  set: GPUBindGroup[],
  render: readonly [number, number],
  work: AnalysisWork,
  resurrects: boolean,
  run: TaaExecution,
  reduced: boolean,
  seeks: boolean,
  fused?: FusedDispatch,
) {
  for (const { at, dispatch, stage } of stagesOf(programs, work, resurrects, run, reduced, seeks)) {
    const { name, pass: descriptor, tile } = dispatch
    const pipeline = fused && name === 'nearest' ? fused.pipeline : stage.get()
    if (!pipeline) continue
    const pass = steps.pass(descriptor)
    if (name === 'nearest' && fused) {
      // The nearest velocity that flattens the motion blur's motion too: a tile of the blur's.
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, fused.group)
      pass.dispatchWorkgroups(ceilDiv(render[0], FUSED_TILE), ceilDiv(render[1], FUSED_TILE))
      continue
    }
    // The shading rejection over its grid's texels, the others over the render texels (the step 1).
    const step = name === 'reject' ? analysisStepOf(work) : 1
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, set[at])
    pass.dispatchWorkgroups(
      ceilDiv(gridSideOf(render[0], step), tile[0]),
      ceilDiv(gridSideOf(render[1], step), tile[1]),
    )
  }
}

const LUMA_PASS: GPUComputePassDescriptor = { label: TAA_MEASURE_FLICKERING_LUMA_PASS }
const COVERAGE_PASS: GPUComputePassDescriptor = { label: TAA_MEASURE_THIN_COVERAGE_PASS }
/** The measures' dispatches, one compute pass but on a frame timed per pass. */
const measureRun = new ComputeRun()

/** A dispatch of a measure over the `render` texels. */
function measurePass(
  descriptor: GPUComputePassDescriptor,
  pipeline: GPUComputePipeline | undefined,
  group: GPUBindGroup,
  render: readonly number[],
) {
  if (pipeline) measureRun.tiled(descriptor, pipeline, group, render[0], render[1], MEASURE_TILE)
}

/** What the thin coverage measure reads of the frame: the visibility buffer and its pages, the
 *  surfaces' flags word, and the index of the thin geometry shading range
 *  (`THIN_GEOMETRY_SHADING_RANGES`). */
export interface MeasuredScene {
  ids: GPUTextureView
  pages: GPUBuffer
  flags: GPUTextureView
  range: number
}

/** The groups of the two measures, over the `image` and the visibility buffer. */
function measureGroups(
  device: GPUDevice,
  layouts: AnalysisLayouts,
  uniform: GPUBuffer,
  image: GPUTextureView,
  visibility: MeasuredScene,
  t: AnalysisTargetViews,
) {
  return {
    luma: device.createBindGroup({
      layout: layouts.measure.luma,
      entries: namedEntries(MEASURE_BINDINGS, {
        view: { buffer: uniform },
        image,
        out: t.measureLuma,
      }),
    }),
    coverage: device.createBindGroup({
      layout: layouts.measure.coverage,
      entries: namedEntries(MEASURE_BINDINGS, {
        view: { buffer: uniform },
        ids: visibility.ids,
        pages: { buffer: visibility.pages },
        out: t.measureCoverage,
        flags: visibility.flags,
      }),
    }),
  }
}

/** The measures' pipelines, the flicker luma's and the thin coverage's. */
type MeasurePipelines = Record<'luma' | 'coverage', ComputeStage>

/** Whether the measures' uniform already holds `scale`, the `render` size and the shading `range`. */
function measureViewHeld(
  written: { scale: number; width: number; height: number; range: number } | undefined,
  scale: number,
  render: readonly number[],
  range: number,
): boolean {
  return (
    !!written &&
    written.scale === scale &&
    written.range === range &&
    written.width === render[0] &&
    written.height === render[1]
  )
}

/** The measures' dispatches over `render` texels: the flicker luma, then the thin coverage where
 *  the thin geometry detection runs. */
function encodeMeasures(
  encoder: GPUCommandEncoder,
  pipelines: MeasurePipelines,
  groups: { luma: GPUBindGroup; coverage: GPUBindGroup },
  render: readonly number[],
  thin: boolean,
) {
  measureRun.begin(encoder)
  measurePass(LUMA_PASS, pipelines.luma.get(), groups.luma, render)
  if (thin) measurePass(COVERAGE_PASS, pipelines.coverage.get(), groups.coverage, render)
  measureRun.end()
}

/**
 * THE MEASURES TAKEN BEFORE THE TRANSLUCENCY, each a dispatch in a compute pass of its own over the
 * `render` texels, on the scene the transparent layers are not yet composed onto: the flicker luma of
 * `image` (`measureFlickerLumaShader`), exposed by `scale`, and where the thin geometry detection runs
 * this image (`thin`) the material's coverage of the visibility buffer (`measureThinCoverageShader`),
 * each into its layer of the measures (`MEASURE_LAYERS`). Their uniform written at the call; their
 * groups made again where what they name moved, two held — the image is one of two targets taking
 * turns.
 */
function createMeasures(device: GPUDevice, layouts: AnalysisLayouts, pipelines: MeasurePipelines) {
  const uniform = uniformBuffer(device, 'Trillion3D TAA measures view', MEASURE_VIEW_BYTES)
  const words = new Float32Array(MEASURE_VIEW_BYTES / 4)
  const identity = createWebgpuBindIdentity(2)
  const held: ({ luma: GPUBindGroup; coverage: GPUBindGroup } | undefined)[] = []
  // What the uniform holds: written again only where one of its words changed.
  let written: { scale: number; width: number; height: number; range: number } | undefined
  return {
    encode(
      encoder: GPUCommandEncoder,
      image: GPUTextureView,
      visibility: MeasuredScene,
      t: AnalysisTargetViews,
      render: readonly number[],
      scale: number,
      thin: boolean,
    ) {
      if (!measureViewHeld(written, scale, render, visibility.range)) {
        words[0] = scale
        words[1] = render[0]
        words[2] = render[1]
        words[3] = visibility.range
        device.queue.writeBuffer(uniform, 0, words)
        written = { scale, width: render[0], height: render[1], range: visibility.range }
      }
      const { next } = identity
      next[0] = image
      next[1] = visibility.ids
      next[2] = visibility.pages
      next[3] = t.measureLuma
      next[4] = t.measureCoverage
      next[5] = visibility.flags
      if (identity.moved() || !held[identity.slot])
        held[identity.slot] = measureGroups(device, layouts, uniform, image, visibility, t)
      encodeMeasures(encoder, pipelines, held[identity.slot]!, render, thin)
    },
    clear() {
      identity.clear()
      held.length = 0
      written = undefined
    },
    /** The uniform given back, with the analysis (`dispose`). */
    destroy: () => uniform.destroy(),
  }
}

/** The nearest velocity that flattens the motion blur's motion into `inputs.flatten`, marked
 *  written: once its program has compiled — known ahead where the chain holds a blur
 *  (`askFusedVelocity`), swapped in by the image that hands a flattening (`fusedSwapped`) — and the
 *  device binds the textures it writes. Read alone: none until it lands, the blur then flattening
 *  its own motion, as where the device cannot bind it. */
function fusedDispatch(
  device: GPUDevice,
  fusedOf: FusedOf,
  groups: AnalysisGroups,
  inputs: TaaInputs,
  t: AnalysisTargetViews,
): FusedDispatch | undefined {
  const { flatten } = inputs
  if (!flatten || !fusedVelocityFits(device.limits, flatten.variant)) return undefined
  const fused = fusedOf(flatten.variant)
  if (!fused.ready) return undefined
  flatten.written = true
  return { pipeline: fused.get()!, group: groups.fused(inputs, t, flatten) }
}

/**
 * The encoding of the analysis of the frame's `inputs` over the `render` size, drawn through an
 * `orthographic` projection or not: each dispatch in its compute pass, the anti-aliaser's last —
 * the `work` the level runs (`AnalysisWork`). The flicker measure, inside the
 * shading rejection, runs where the level rejects by it or an analysis view is shown
 * (`view.quality.x`, `view.params.w`); elsewhere the flicker history waits unwritten — an image
 * running it again drops the history (`encodeTaaPass`); the thin geometry detection is left out
 * where the level runs none, the passes that read its mask then reading none (`view.quality.w`).
 * The frames of `slices` are those the image reads, resurrects from and writes; the reprojection
 * and the shading rejection resurrect where they say the history `resurrects`; the shading rejection
 * reads the colour of the history's frame `slices.previous` among `history`. The two flicker
 * histories take turns, each image reading the one the last image wrote. Without the
 * anti-aliaser, its target is left as it is: the history update, which takes the neutral offset
 * where the level runs none, reads none (`view.quality.y`). The programs are those `run` executes
 * (`variantOf`): in 16 bits where it asks and the device grants them, the shading rejection and
 * the shading rejection as a subgroup where its wave is the tile's width.
 */
function createAnalysisEncoding(
  device: GPUDevice,
  programs: Pipelines,
  fusedOf: FusedOf,
  groups: AnalysisGroups,
  targets: AnalysisTargets,
) {
  /** The flicker history the last image wrote, which this one reads. */
  let flicker = 0
  return (
    steps: ComputeRun,
    inputs: TaaInputs,
    render: readonly [number, number],
    orthographic: boolean,
    slices: FrameSlices,
    history: readonly HistoryFrame[],
    work: AnalysisWork = FULL_ANALYSIS,
    run: TaaExecution,
  ) => {
    const t = targets.views
    if ((orthographic ? 2 : 1) > t.occluderSlices) targets.addOccluderSlice(t)
    // The groups first: the nearest velocity's that flattens the blur's motion follows their inputs.
    const set = groups.of(inputs, t, slices, flicker, history)
    flicker = 1 - flicker
    const fused = fusedDispatch(device, fusedOf, groups, inputs, t)
    const { resurrects } = slices
    dispatchAnalysis(
      steps,
      programs,
      set,
      render,
      work,
      resurrects,
      run,
      !!inputs.reducedTranslucency,
      !!inputs.seeks,
      fused,
    )
  }
}

/** The analysis's `askFused`, which keeps what was asked ahead: the programs are found by a string
 *  key (`lazily`), so a frame entry that asks again reads this instead, and allocates nothing. Each
 *  known ahead: asked for the session's first image, which waits for it, started after it, no frame
 *  held (`askedWhileLoading`). */
function createFusedAsk(device: GPUDevice, programs: Pipelines) {
  const askedFused = new Set<BlurVariant>()
  return (variant: BlurVariant) => {
    if (askedFused.has(variant)) return
    askedFused.add(variant)
    if (fusedVelocityFits(device.limits, variant))
      askedWhileLoading(device, programs.fused(variant))
  }
}

/** The nearest velocity's program for a blur of a variant (`lastFusedOf`). */
type FusedOf = (variant: BlurVariant) => ReturnType<Pipelines['fused']>

/** The program of the last variant asked, kept for the image's swap (`fusedSwapped`) and its
 *  dispatch (`fusedDispatch`) alike: its string key (`lazily`) is made again only where the variant
 *  moves, so a moving image allocates nothing. */
function lastFusedOf(programs: Pipelines): FusedOf {
  let last: BlurVariant | undefined, fused: ReturnType<Pipelines['fused']> | undefined
  return (variant) => {
    if (variant !== last) fused = programs.fused((last = variant))
    return fused!
  }
}

/** The analysis's `fusedSwapped`: whether the nearest velocity that flattens a blur of `variant` is
 *  compiled where the device binds it, swapped in where it is not (`programSwapped`) — the blur
 *  flattening its own motion meanwhile, as where the device cannot bind it. */
function createFusedSwapped(device: GPUDevice, fusedOf: FusedOf) {
  return (variant: BlurVariant, gate: LandingGate) =>
    fusedVelocityFits(device.limits, variant) && programSwapped(device, fusedOf(variant), gate)
}

/** The analysis's members that read its `targets`, each an accessor `joined` keeps as one: their
 *  bytes, shape, size, grid and views. */
function targetMembers(targets: AnalysisTargets) {
  return {
    get bytes() {
      return targets.bytes
    },
    /** The shape the targets were made for, none before `allocate`. */
    get shape() {
      return targets.shape
    },
    /** The size the targets are made at, 0 × 0 before `allocate`. */
    get width() {
      return targets.width
    },
    get height() {
      return targets.height
    },
    /** The grid the shading analysis runs on, its targets' size and step (`gridSizeOf`). */
    get shading() {
      return targets.shading
    },
    /** The views of the targets the history update reads (`TAA_BINDINGS`). */
    get views() {
      return targets.views
    },
  }
}

/** The encoding of the measures taken before the translucency is composed onto an image: false, none
 *  encoded, before the targets are made. */
function createMeasureEncoding(
  targets: AnalysisTargets,
  measures: ReturnType<typeof createMeasures>,
) {
  return (
    encoder: GPUCommandEncoder,
    image: GPUTextureView,
    visibility: MeasuredScene,
    render: readonly number[],
    scale: number,
    thin: boolean,
  ) => {
    if (!targets.shape) return false
    measures.encode(encoder, image, visibility, targets.views, render, scale, thin)
    return true
  }
}

/**
 * The temporal pass's render-resolution analysis, before the history update, each step a dispatch
 * in a compute pass of its own (`DISPATCHES`), over the rendered size of targets made at the
 * render targets' size (`allocate`), the largest a frame is drawn at:
 * 1. the nearest velocity (`nearestVelocityWgsl.ts`), which finds each texel's closest surface,
 *    scatters the occluder words and, where the level reprojects by the field, writes each
 *    texel's jacobian and boundary;
 * 2. the history reprojection (`reprojectWgsl.ts`), which dilates the velocity stage's vectors by it
 *    and reads the occluder words: each texel's reprojection word and vector; and the image's colour
 *    for the passes after the analysis, the scene colour the history update reads and the LDR luma
 *    the anti-aliaser browses;
 * 3. the thin geometry detection (`thinGeometryWgsl.ts`), which writes the thin geometry history
 *    and this image's mask, where the level runs it (`AnalysisWork`);
 * 4. the shading rejection (`rejectionWgsl.ts`), on the grid of the step the work sets
 *    (`analysisStepOf`: 2×2 render texels pooled, or the render texels where the thin geometry
 *    detection runs), which brings its histories to this image — the
 *    shading history of the last image's frame and, where the history resurrects, of the frame a
 *    pixel may be resurrected from, the flicker history, and where a quad stands still the last
 *    image's colour history at the points its texels sampled (`analysisHistoriesWgsl.ts`) —, measures
 *    the flicker first (`flickerMeasureWgsl.ts`), where the level rejects by it, writing the flicker
 *    history of this image, rejects each frame's history widened by the flicker's error, decides the
 *    frame each pixel keeps, writes the rejection the history update reads, the shading history
 *    of this image's frame and the reprojection of the pixels resurrected;
 * 5. the spatial anti-aliaser (`spatialAntiAliasingWgsl.ts`), which empties the occluder words for
 *    the next image, and where the level runs one browses the edges the rejection asks it on.
 * Its layouts, programs, targets and groups are `analysisLayouts.ts`, `analysisPipelines.ts`,
 * `analysisTargets.ts` and `analysisGroups.ts`.
 */
export async function createTaaAnalysis(
  device: GPUDevice,
  sampler: GPUSampler,
  uniform: GPUBuffer,
  packed = true,
) {
  const formats = historyFormatsOf(device.features, packed)
  const layouts = createAnalysisLayouts(device, formats)
  const programs = await createAnalysisPipelines(device, layouts, formats)
  const groups = createAnalysisGroups(device, layouts, uniform, sampler)
  const measures = createMeasures(device, layouts, programs.measures)
  const targets = createAnalysisTargets(device, () => {
    groups.clear()
    measures.clear()
  })
  const fusedOf = lastFusedOf(programs)
  return joined(targetMembers(targets), {
    /** Makes the targets at `w × h` for the history `shape`, the former ones dropped (the histories
     *  start empty), and asks the programs it runs beyond the pass's own (`shapeStages`). */
    allocate(w: number, h: number, shape: AnalysisShape) {
      targets.allocate(w, h, shape)
      for (const stage of programs.shapeStages(shape)) stage?.ask()
    },
    /** The nearest velocity that also flattens the motion of a blur of `variant`, where the
     *  device binds what it writes, known ahead (`createFusedAsk`). */
    askFused: createFusedAsk(device, programs),
    /** Whether it is compiled, swapped in where it is not (`createFusedSwapped`). */
    fusedSwapped: createFusedSwapped(device, fusedOf),
    /** Starts, or compiles for a caller that waits, the steps that read translucency drawn smaller
     *  than the image, on the grid of the step the targets are made for (`createReduced`). */
    ...createReduced(programs, targets),
    /** The programs an analysis of `shape` runs beyond the pass's own, asked where its targets are
     *  made (`allocate`). */
    shapeStages: programs.shapeStages,
    /** The programs the analysis of `work` runs for an image (`stagesOf`): the chain's, each step
     *  reading what the one before wrote. */
    stages: (
      work: AnalysisWork,
      resurrects: boolean,
      run: TaaExecution,
      reduced: boolean,
      seeks = false,
    ) =>
      Array.from(stagesOf(programs, work, resurrects, run, reduced, seeks), ({ stage }) => stage),
    /** Encodes the measures taken before the translucency is composed onto `image` (`measures`). */
    measure: createMeasureEncoding(targets, measures),
    encode: createAnalysisEncoding(device, programs, fusedOf, groups, targets),
    release: targets.release,
    /** Gives back what the analysis holds past its targets (`release`): the measures' uniform. */
    dispose: measures.destroy,
  })
}
