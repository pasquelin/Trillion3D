import { createCheckedShaderModule } from '../../gpu/core/shaderModule.ts'
import {
  TAA_DECIMATE_HISTORY_PASS,
  TAA_DETECT_THIN_GEOMETRY_PASS,
  TAA_RELAX_THIN_GEOMETRY_PASS,
  TAA_DILATE_VELOCITY_PASS,
  TAA_REJECT_SHADING_PASS,
  TAA_SPATIAL_ANTI_ALIASING_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { buildComputeStage, preparedComputeStage } from '../../gpu/core/computeStages.ts'
import type { AnalysisLayouts } from './analysisLayouts.ts'
import { TEXEL_TILE } from './velocityWgsl.ts'
import { type BlurVariant, FLATTEN_TILE } from '../../modules/effects/motionBlur/engine.ts'
import { velocityShader } from './nearestVelocityWgsl.ts'
import { reprojectShader } from './reprojectWgsl.ts'
import {
  THIN_GEOMETRY_PLAN,
  THIN_RELAXATION_TILE,
  thinGeometryShader,
  thinRelaxationShader,
} from './thinGeometryWgsl.ts'
import { measureFlickerLumaShader, measureThinCoverageShader } from './flickerLumaWgsl.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import {
  REJECT_SHADING_STRIDE,
  laneRowsOf,
  REJECT_SHADING_TILE,
  rejectionWaveOf,
} from './rejectionNetworkWgsl.ts'
import { SPATIAL_AA_TILE, spatialAntiAliasingShader } from './spatialAntiAliasingWgsl.ts'
import type { AnalysisFormats, AnalysisShape } from './analysisTargets.ts'
import type { PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { taaExecutionOf, type TaaExecution, type Wave } from './waveOps.ts'
import type { AnalysisStep } from './levels.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'

/** A compute stage prepared off the frame (`preparedComputeStage`). */
type PreparedStage = ReturnType<typeof preparedComputeStage>

/** Compiles one program of the analysis on `layout`, its entry point `entryPoint`, its overrides
 *  `constants`. */
type Stage = (
  layout: GPUBindGroupLayout,
  module: Promise<GPUShaderModule>,
  entryPoint: string,
  constants?: Record<string, number>,
) => ReturnType<typeof buildComputeStage>

/** The texels a workgroup of the nearest velocity covers across and down: a tile of the motion blur's
 *  where it flattens the blur's motion too. */
export const FUSED_TILE = FLATTEN_TILE

/** The dispatches of the analysis, in the order of their compute passes, each timed under its
 *  `pass`, its descriptor and label: the render texels a workgroup writes across and
 *  down (`tile`) — the nearest velocity and the reprojection, a texel a lane, the thin geometry
 *  detection, a tile, the shading rejection (the flicker measure inside it), the inner square of its tile,
 *  and the spatial anti-aliaser, a texel a lane —; the thin geometry's weight relaxation runs after
 *  the detection. */
export const DISPATCHES = [
  {
    name: 'nearest',
    pass: { label: TAA_DILATE_VELOCITY_PASS },
    tile: [TEXEL_TILE, TEXEL_TILE],
  },
  {
    name: 'reproject',
    pass: { label: TAA_DECIMATE_HISTORY_PASS },
    tile: [TEXEL_TILE, TEXEL_TILE],
  },
  {
    name: 'thin',
    pass: { label: TAA_DETECT_THIN_GEOMETRY_PASS },
    tile: [THIN_GEOMETRY_PLAN.width, THIN_GEOMETRY_PLAN.height],
  },
  {
    name: 'relaxation',
    pass: { label: TAA_RELAX_THIN_GEOMETRY_PASS },
    tile: [THIN_RELAXATION_TILE, THIN_RELAXATION_TILE],
  },
  {
    name: 'reject',
    pass: { label: TAA_REJECT_SHADING_PASS },
    tile: [REJECT_SHADING_STRIDE, REJECT_SHADING_STRIDE],
  },
  {
    name: 'antiAlias',
    pass: { label: TAA_SPATIAL_ANTI_ALIASING_PASS },
    tile: [SPATIAL_AA_TILE, SPATIAL_AA_TILE],
  },
] as const

/** The stage `entryPoint` of `module` on the one group `layout`, its overrides `constants`, prepared
 *  off the frame under `label`. */
const preparedOn = (
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  module: GPUShaderModule,
  entryPoint: string,
  constants: Record<string, number> | undefined,
  label: string,
) =>
  preparedComputeStage(
    device,
    device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    module,
    entryPoint,
    constants,
    label,
  )

const built = (pipeline: GPUComputePipeline): Built => {
  const made: Built = {
    prepare: () => Promise.resolve(),
    start: () => made,
    ask: () => made,
    ready: true,
    pending: false,
    refused: false,
    unavailable: false,
    ended: true,
    get: () => pipeline,
  }
  return made
}

/** Compiles the program of a module checked off the thread, once it is: each text is compiled at
 *  its call, so the call names what it compiles. */
const stageOf =
  (device: GPUDevice): Stage =>
  async (layout, module, entryPoint, constants) => {
    const compiled = await module
    return buildComputeStage(device, [layout], compiled, entryPoint, constants, compiled.label)
  }

/** A program and the twins a device may run it as: in 16 bits (`half`, where the device grants
 *  16-bit shader floats), as a subgroup of the tile's width (`wave`, `rejectionWaveOf`), and both
 *  (`waveHalf`). A twin is left out where the device does not run it or the driver refuses it. */
type Family<T> = {
  plain: T
  half?: T | undefined
  wave?: T | undefined
  waveHalf?: T | undefined
}

/** The family `family` with `make` applied to each of its members. */
const mapFamily = <A, B>(family: Family<A>, make: (member: A) => B): Family<B> => ({
  plain: make(family.plain),
  half: family.half ? make(family.half) : undefined,
  wave: family.wave ? make(family.wave) : undefined,
  waveHalf: family.waveHalf ? make(family.waveHalf) : undefined,
})

/** The family of the program `shaderOf` writes for a precision and a wave (`half`, `runAs`), its
 *  modules labelled `label` and checked off the thread: the twins the device runs, `half` and `wave`
 *  as it has them. */
function shaderFamily(
  device: GPUDevice,
  label: string,
  shaderOf: (half: boolean, runAs?: Wave) => string,
  half: boolean,
  wave: Wave | undefined,
): Family<Promise<GPUShaderModule>> {
  const moduleOf = (precise: boolean, runAs?: Wave) => {
    const waveLabel = runAs ? ` wave ${runAs.lanes}${runAs.pinned ? ' pinned' : ''}` : ''
    return createCheckedShaderModule(
      device,
      shaderOf(precise, runAs),
      `${label}${precise ? '_F16' : ''}${waveLabel}`,
    )
  }
  return {
    plain: moduleOf(false),
    half: half ? moduleOf(true) : undefined,
    wave: wave ? moduleOf(false, wave) : undefined,
    waveHalf: wave && half ? moduleOf(true, wave) : undefined,
  }
}

/** The modules the twin stages are made from, checked off the thread: the shading rejection. */
type TwinModules = Record<'velocity' | 'reproject', Promise<GPUShaderModule>> & {
  reject: Family<Promise<GPUShaderModule>>
}

/** The programs of the analysis's dispatches, compiled together, with the twins of the shading
 *  rejection (`Family`), the 16-bit twin of the anti-aliaser (`halfFloats`:
 *  the device grants 16-bit shader floats): one a driver refuses is left out, the plain one the
 *  others'. */
async function compileDispatches(
  device: GPUDevice,
  layouts: AnalysisLayouts,
  { antiAlias: antiAliasFormat, measure, luma }: AnalysisFormats,
  modules: TwinModules,
  halfFloats: boolean,
) {
  const stage = stageOf(device)
  const optionalStage = (
    layout: GPUBindGroupLayout,
    module: Promise<GPUShaderModule> | undefined,
    entryPoint: string,
  ) => module && stage(layout, module, entryPoint).catch(() => undefined)
  // The anti-aliaser, in 16 bits where `half`.
  const antiAliasModule = (half: boolean) =>
    createCheckedShaderModule(
      device,
      spatialAntiAliasingShader(antiAliasFormat, half, luma),
      half ? 'TAA_SPATIAL_AA_F16' : 'TAA_SPATIAL_AA',
    )
  const familyStages = async (
    layout: GPUBindGroupLayout,
    modules: Family<Promise<GPUShaderModule>>,
    entryPoint: string,
  ): Promise<Family<GPUComputePipeline>> => {
    const [plain, half, wave, waveHalf] = await Promise.all([
      stage(layout, modules.plain, entryPoint),
      optionalStage(layout, modules.half, entryPoint),
      optionalStage(layout, modules.wave, entryPoint),
      optionalStage(layout, modules.waveHalf, entryPoint),
    ])
    return { plain, half, wave, waveHalf }
  }
  const [velocity, reproject, thin, reject, antiAlias, antiAliasHalf, relaxation] =
    await Promise.all([
      stage(layouts.velocity, modules.velocity, 'nearestVelocity'),
      stage(layouts.reproject, modules.reproject, 'reprojectHistories'),
      stage(
        layouts.thin,
        createCheckedShaderModule(device, thinGeometryShader(), 'TAA_THIN_GEOMETRY'),
        'detectThinGeometry',
      ),
      // The shading rejection in its twins: run by an execution that asks them (`variantOf`).
      familyStages(layouts.rejectShading, modules.reject, 'rejectShading'),
      stage(layouts.antiAlias, antiAliasModule(false), 'spatialAntiAliasing'),
      // The anti-aliaser in 16 bits: run by an execution that asks it (`TaaExecution.half`).
      optionalStage(
        layouts.antiAlias,
        halfFloats ? antiAliasModule(true) : undefined,
        'spatialAntiAliasing',
      ),
      stage(
        layouts.relaxation,
        createCheckedShaderModule(device, thinRelaxationShader(measure), 'TAA_THIN_RELAXATION'),
        'relaxThinGeometryWeight',
      ),
    ])
  return { velocity, reproject, thin, reject, antiAlias, antiAliasHalf, relaxation }
}

/** The measures taken before the translucency (`TaaAnalysis.measure`), compiled together. */
function compileMeasures(
  device: GPUDevice,
  layouts: AnalysisLayouts,
  { measure }: AnalysisFormats,
) {
  const stage = stageOf(device)
  return Promise.all([
    stage(
      layouts.measure.luma,
      createCheckedShaderModule(device, measureFlickerLumaShader(measure), 'TAA_MEASURE_LUMA'),
      'measureFlickeringLuma',
    ),
    stage(
      layouts.measure.coverage,
      createCheckedShaderModule(device, measureThinCoverageShader(measure), 'TAA_MEASURE_COVERAGE'),
      'measureThinGeometryCoverage',
    ),
  ])
}

/** The pipeline constants of the shading rejection of a history that `resurrects` or not, on a grid
 *  of `step` (`analysisStepOf`): none at the programs' own, a history that resurrects nothing on the
 *  grid of two. */
const rejectionConstants = (resurrects: boolean, step: AnalysisStep) =>
  resurrects || step === 1
    ? { ...(resurrects && { RESURRECTION: 1 }), ...(step === 1 && { STEP: 1 }) }
    : undefined

/** The variant that does what each does with less: the plain one for the 16-bit and the wave ones,
 *  the 16-bit one for the wave in 16 bits — the one that stands in for a member a family leaves out
 *  (`variants`), and the one a variant whose pipeline a driver refused runs (`stagesOf`). */
export const LESSER = [0, 0, 0, 1] as const

/** The shading rejection on the render texels (`STEP` 1, `analysisStepOf`), made off the frame from
 *  the family's `modules`, by whether the history resurrects, one program a module: `of` the one the
 *  variant an execution runs reads (`variantOf`: a variant left out runs the one that does what it
 *  does with less), `all` those of every module, asked where the analysis is made on the render
 *  texels, as the grid's are made with the pass. */
function fineStagesOf(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  modules: Family<GPUShaderModule>,
) {
  const held = [
    new Map<GPUShaderModule, PreparedStage>(),
    new Map<GPUShaderModule, PreparedStage>(),
  ]
  const members = variants(modules),
    distinct = [...new Set(members)]
  const stageOf = (resurrects: boolean, module: GPUShaderModule) =>
    entryOf(held[Number(resurrects)], module, () => {
      const constants = rejectionConstants(resurrects, 1)
      return preparedOn(device, layout, module, 'rejectShading', constants, module.label)
    })
  return {
    of: (resurrects: boolean, variant: number) => stageOf(resurrects, members[variant]),
    /** Those of every module, for a history that `resurrects` or not. */
    all: (resurrects: boolean) => distinct.map((module) => stageOf(resurrects, module)),
  }
}

/**
 * The stages made at the first ask only, off the modules of the dispatches: the reprojection and
 * the shading rejection of a history that resurrects (`RESURRECTION`), and the shading rejection on
 * the render texels (`fine`, `fineStagesOf`).
 */
async function twinStages(device: GPUDevice, layouts: AnalysisLayouts, modules: TwinModules) {
  const resurrecting = (layout: GPUBindGroupLayout, module: GPUShaderModule, entryPoint: string) =>
    preparedOn(device, layout, module, entryPoint, { RESURRECTION: 1 }, module.label)
  const settled = (module: Promise<GPUShaderModule> | undefined) => module?.catch(() => undefined)
  const reject: Family<GPUShaderModule> = {
    plain: await modules.reject.plain,
    half: await settled(modules.reject.half),
    wave: await settled(modules.reject.wave),
    waveHalf: await settled(modules.reject.waveHalf),
  }
  const resurrected = {
    reproject: resurrecting(layouts.reproject, await modules.reproject, 'reprojectHistories'),
    reject: mapFamily(reject, (module) =>
      resurrecting(layouts.rejectShading, module, 'rejectShading'),
    ),
  }
  return { resurrected, fine: fineStagesOf(device, layouts.rejectShading, reject) }
}

/** The programs an analysis of `shape` runs beyond those made with the pass (`twinStages`), asked
 *  where its targets are made: of a history that resurrects, where it has frames to; the shading
 *  rejection of its step alone, the one its images bind (`stagesOf`) — the grid's of a history that
 *  resurrects, or the render texels' (`fine`) of the histories it runs. */
const shapeStagesOf =
  (
    resurrected: Awaited<ReturnType<typeof twinStages>>['resurrected'],
    fine: ReturnType<typeof fineStagesOf>,
  ) =>
  ({ sequence, step }: Pick<AnalysisShape, 'sequence' | 'step'>): (PreparedStage | undefined)[] => {
    if (sequence.storage === 1) return step === 1 ? fine.all(false) : []
    return step === 1
      ? [resurrected.reproject, ...fine.all(false), ...fine.all(true)]
      : [resurrected.reproject, ...Object.values(resurrected.reject)]
  }

/** The dispatches that read the translucency, made again for layers drawn smaller (`lazyStagesOf`). */
type ReducedDispatch = 'reject' | 'relaxation'

/** The programs made at the first dispatch that asks them, one a key. */
function stageCache(device: GPUDevice) {
  const held = new Map<string, PreparedStage>()
  return (
    key: string,
    layout: GPUBindGroupLayout,
    label: string,
    code: () => string,
    entry: string,
    constants?: Record<string, number>,
  ) => {
    let stage = held.get(key)
    if (!stage) {
      const module = device.createShaderModule({ label, code: code() })
      held.set(key, (stage = preparedOn(device, layout, module, entry, constants, label)))
    }
    return stage
  }
}

/**
 * The programs made at the first ask, off the frame, each held under its key in one map: the nearest velocity that also flattens the
 * motion of a blur of a variant (`fused`, its own module), and the two steps that read the translucency the image was composed with, for
 * layers drawn smaller than the image (`reduced`, `TaaInputs.reducedTranslucency`): their own text, which reads the layers bilinear
 * (`layersRead`) — a share of 100 never builds them, and keeps the programs it had. The shading rejection's is by its variant and whether
 * the history resurrects, the relaxation's alone; its own too is the rejection that seeks the edges of what moves (`TaaInputs.seeks`).
 */
function lazyStagesOf(
  device: GPUDevice,
  layouts: AnalysisLayouts,
  { guide, measure }: AnalysisFormats,
  half: boolean,
  wave: Wave | undefined,
) {
  // The texels a lane of the shading rejection holds on this device, the same as the main modules'.
  const rows = laneRowsOf(device.limits)
  const lazily = stageCache(device)
  return {
    fused: (variant: BlurVariant) =>
      lazily(
        `fused ${variant.directions} ${variant.flat}`,
        layouts.fusedVelocity(variant),
        'TAA_VELOCITY',
        () => velocityShader(variant),
        'nearestVelocity',
      ),
    reduced: (
      name: ReducedDispatch,
      resurrects: boolean,
      variant: number,
      step: AnalysisStep,
      smaller = true,
      seeks = false,
    ) => {
      if (name === 'relaxation')
        return lazily(
          'reduced relaxation',
          layouts.relaxation,
          'TAA_THIN_RELAXATION reduced',
          () => thinRelaxationShader(measure, true),
          'relaxThinGeometryWeight',
        )
      const precise = half && (variant & 1) !== 0,
        runAs = (variant & 2) !== 0 ? wave : undefined
      return lazily(
        `reject ${smaller} ${seeks} ${variant} ${resurrects} ${rows} ${step}`,
        layouts.rejectShading,
        `TAA_REJECT_SHADING${smaller ? ' reduced' : ''}${seeks ? ' seeking' : ''}`,
        () => rejectShadingShader(guide, precise, runAs, smaller, rows, seeks),
        'rejectShading',
        rejectionConstants(resurrects, step),
      )
    },
  }
}

/** The compute programs of the analysis, compiled together off the thread. */
async function computePipelines(
  device: GPUDevice,
  layouts: AnalysisLayouts,
  formats: AnalysisFormats,
) {
  const { guide, color, luma } = formats
  const half = device.features.has('shader-f16')
  // The wave the shading rejection runs as is the subgroup of the tile's width, the history update's
  // choice of it (`taaExecutionOf`, `waveOps.ts`): the one a device that runs it has.
  const wave = rejectionWaveOf(taaExecutionOf(device, true, REJECT_SHADING_TILE, false).wave)
  // The texels a lane of the shading rejection holds: two where the device grants the 512
  // invocations along x, else four (`laneRowsOf`).
  const rows = laneRowsOf(device.limits)
  const modules: TwinModules = {
    velocity: createCheckedShaderModule(device, velocityShader(), 'TAA_VELOCITY'),
    reproject: createCheckedShaderModule(device, reprojectShader(color, luma), 'TAA_REPROJECT'),
    reject: shaderFamily(
      device,
      'TAA_REJECT_SHADING',
      (precise, runAs) => rejectShadingShader(guide, precise, runAs, false, rows),
      half,
      wave,
    ),
  }
  const [
    { velocity, reproject, thin, reject, antiAlias, antiAliasHalf, relaxation },
    [measureLuma, measureCoverage],
  ] = await Promise.all([
    compileDispatches(device, layouts, formats, modules, half),
    compileMeasures(device, layouts, formats),
  ])
  const { resurrected, fine } = await twinStages(device, layouts, modules)
  return {
    pipelines: {
      nearest: built(velocity),
      reproject: built(reproject),
      thin: built(thin),
      antiAlias: built(antiAlias),
      relaxation: built(relaxation),
    },
    reject: mapFamily(reject, built),
    measures: { luma: built(measureLuma), coverage: built(measureCoverage) },
    resurrected,
    fine,
    antiAliasHalf: antiAliasHalf && built(antiAliasHalf),
    /** The programs made at the first ask: the nearest velocity's that also flatten the motion of a blur of a variant (`fused`) and
     *  those of the steps that read translucency drawn smaller than the image (`reduced`). */
    ...lazyStagesOf(device, layouts, formats, half, wave),
    shapeStages: shapeStagesOf(resurrected, fine),
  }
}

/** A pipeline of the analysis, ready or prepared off the frame. */
type Built = PreparedPipeline<GPUComputePipeline>

/** A dispatch's pipelines by the program an execution runs it as (`variantOf`). */
type Variants = readonly [Built, Built, Built, Built]

/** A dispatch's pipelines: by whether the history resurrects, then by variant. */
type DispatchStages = readonly [Variants, Variants]

/** The variant of a dispatch `run` executes: its 16-bit program (`TaaExecution.half`) and, past
 *  them, the one run as a subgroup of the tile's width (`rejectionWaveOf`), the shading
 *  rejection's alone. */
export const variantOf = ({ half, wave }: TaaExecution) =>
  Number(half) + 2 * Number(!!rejectionWaveOf(wave))

/** The members of a family by variant: where a program is left out (a device that does not run it,
 *  a driver that refuses it) the one that does what it does with less (`LESSER`). */
const variants = <T>({ plain, half, wave, waveHalf }: Family<T>) => {
  const members: [T, T | undefined, T | undefined, T | undefined] = [plain, half, wave, waveHalf]
  for (const [at, lesser] of LESSER.entries()) members[at] ??= members[lesser]
  return members as readonly [T, T, T, T]
}

/** The pipeline of each dispatch of `DISPATCHES`, in their order, as `DispatchStages` orders them. */
function dispatchStages({
  pipelines,
  resurrected,
  reject,
  antiAliasHalf,
}: Awaited<ReturnType<typeof computePipelines>>): readonly DispatchStages[] {
  const by = (plain: Variants, resurrecting = plain): DispatchStages => [plain, resurrecting]
  const byName = {
    nearest: by(variants({ plain: pipelines.nearest })),
    reproject: by(
      variants({ plain: pipelines.reproject }),
      variants({ plain: resurrected.reproject }),
    ),
    thin: by(variants({ plain: pipelines.thin })),
    reject: by(variants(reject), variants(resurrected.reject)),
    antiAlias: by(variants({ plain: pipelines.antiAlias, half: antiAliasHalf })),
    relaxation: by(variants({ plain: pipelines.relaxation })),
  }
  return DISPATCHES.map(({ name }) => byName[name])
}

/**
 * The analysis's programs: its dispatches' compute pipelines (`stages`), in the order of their
 * `DISPATCHES`, each with the reprojection's and the shading rejection's of a history that
 * resurrects (asked only by one) and the 16-bit twins of the shading rejection (its resurrecting
 * one too), of the flicker measure and the anti-aliaser where the device grants 16-bit shader floats; the shading rejection stores the shading
 * histories in `formats.guide`, the reprojection the scene colour in `formats.color`; the
 * spatial anti-aliaser's, last, stores to a target of `formats.antiAlias`.
 */
export async function createAnalysisPipelines(
  device: GPUDevice,
  layouts: AnalysisLayouts,
  formats: AnalysisFormats,
) {
  const compiled = await computePipelines(device, layouts, formats)
  const { measures, fused, reduced, fine, shapeStages } = compiled
  return {
    stages: dispatchStages(compiled),
    /** The shading rejection on the render texels, at the first ask (`fineStagesOf`). */
    fine,
    /** The measures taken before the translucency, encoded apart (`TaaAnalysis.measure`). */
    measures,
    fused,
    /** The programs of the steps that read translucency drawn smaller than the image (`reducedStagesOf`). */
    reduced,
    shapeStages,
  }
}
