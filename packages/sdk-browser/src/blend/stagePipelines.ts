import { gpuCapsOf } from '../gpu/core/gpuCaps.ts'
import { reflectionForwardLayout } from '../lighting/reflections/forwardLayout.ts'
import { REFLECTION_LIGHT_VIEW_BINDING } from '../lighting/rays/view/viewLayout.ts'
import type { FrontOutputs } from '../lighting/reflections/frontLayer.ts'
import { DEPTH_COMPARE_OR_EQUAL } from '../camera/depthConvention.ts'
import {
  pipelineLayoutOf,
  preparedPipeline,
  type PreparedPipeline,
} from '../lighting/deferred/fullscreen.ts'
import { blendLightingConstant, blendLightingOf } from '../materials/surface/blendLightSource.ts'
import { blendModeConstant } from '../materials/surface/materialBlending.ts'
import { feedbackConstants } from '../materials/virtual/requestWgsl.ts'
import { blendTargets } from './blendTargets.ts'
import type { BlendGpuItem } from './state.ts'
import type { ReachedBy } from './reach.ts'
import type { ContractKey } from '../lighting/deferred/contractCuts.ts'
import type { SwappedProgram } from '../lighting/deferred/forwardVariants.ts'
import type { LandingGate } from '../lighting/deferred/compileLedger.ts'
import type { TranslucentMaterialShadow, TranslucentShadow } from '../lighting/direct/shadowWgsl.ts'
import type { Clipping } from '../gpu/core/clipDistances.ts'
import type { SurfaceProgram } from '../materials/graph/surfaceProgram.ts'
import type { WpoSet } from '../materials/graph/wpoProgram.ts'
import { DEPTH_FORMAT } from '../scene/targetFormats.ts'
import {
  CULL_MODES,
  cullOf,
  modulatesRank,
  transmitsRank,
  variantBlending,
  variantLighting,
  variantOfBlend,
} from './plan/planCull.ts'
import type { DualPasses } from './pipelines.ts'
import type { ObjectShadowAtlasRead } from '../gpu/core/objectShadowRead.ts'
import type { VertexReads } from './cloudVertexText.ts'
import type { TranslucentScene } from './shader.ts'
import type { WaterPipelines } from '../modules/water/engine.ts'
import type { BlendVariant } from './variant.ts'
import type { OitPipelines } from './oit/oitPipelines.ts'

/** Pipelines a transparent pass picks by plan rank (`draw.ts`): the blend pass's modes and
 *  transmissive culls, `filtered` in an image with display layers (`display/displayFilter.ts`); a rank
 *  the pass `skips` is not drawn (the display mask draws the filtering modes alone, the distortion
 *  the transmissive items alone). */
export type RankedPipelines = {
  at(rank: number, filtered?: boolean): GPURenderPipeline | undefined
  skips?(rank: number): boolean
  /** Starts compiling every pipeline of the set off the frame, none waiting for it (`startedRanked`). */
  start?(): void
}

/** The ranks a pass of one target draws: the translucency target's — every mode that adds to it, the
 *  transmissive layers —, the modulation target's — the modes that multiply the scene. */
type TargetRanks = 'translucency' | 'modulation'
const RANKS_OF: Record<TargetRanks, (rank: number) => boolean> = {
  translucency: (rank) => !modulatesRank(rank),
  modulation: modulatesRank,
}
const restrictions = new WeakMap<RankedPipelines, Partial<Record<TargetRanks, RankedPipelines>>>()
/** `set` drawing the ranks of `target` alone, made once for a set and a target. */
export function onTarget(set: RankedPipelines, target: TargetRanks): RankedPipelines {
  let made = restrictions.get(set)
  if (!made) restrictions.set(set, (made = {}))
  return (made[target] ??= {
    at: (rank, filtered) => set.at(rank, filtered),
    skips: (rank) => !!set.skips?.(rank) || !RANKS_OF[target](rank),
  })
}

/**
 * What a blend program draws its transmissive items with (`./transmission/pipelines.ts`), each set picked
 * by a plan rank's cull past the blend modes' (`TRANSMIT_BASE`): the layer under the single-source
 * fallback on the blend pass's targets (`over`), under its dual blend on the translucency target
 * alone (`dual`, none on a device without `dual-source-blending`) and on the modulation target
 * (`dualModulate`, the request beside it), the request alone of the layers that pass multiplies
 * nothing by (`coverage`), the responsiveness pass (`responsive`), the distortion's accumulation — of the refracting ranks
 * alone (`distortion`), on the blend group and its own (`distortionGroup`) — and its
 * full-screen application (`apply`, on an empty group 0, `applyEmpty`, and its own, `applyGroup`);
 * then the compile of what the scene reaches (`precompile`).
 */
export interface TransmitPipelines {
  readonly over: RankedPipelines
  readonly dual?: RankedPipelines
  readonly dualModulate?: RankedPipelines
  readonly coverage: RankedPipelines
  readonly responsive: RankedPipelines
  /** The layers' motion pass's (`drawLayerMotion`). */
  readonly moved?: RankedPipelines
  /** The alpha holdout's accumulation (`holdout.ts`). */
  readonly holdout: RankedPipelines
  readonly distortion: RankedPipelines
  readonly apply: PreparedPipeline<GPURenderPipeline>
  /** The application for an image whose water tells where it read its bed, made at the first that asks it. */
  applyPlaced(): PreparedPipeline<GPURenderPipeline>
  /** The distortion's whole chain, its accumulation's culls then its application, made once (`listSwapped`). */
  distortionChain(): readonly PreparedPipeline<unknown>[]
  readonly applyEmpty: GPUBindGroup
  distortionGroup(view: GPUBuffer, depth: GPUTextureView): GPUBindGroup
  applyGroup(
    view: GPUBuffer,
    offsets: GPUTextureView,
    scene: GPUTextureView,
    place: GPUTextureView,
  ): GPUBindGroup
  precompile(reached: {
    responsive: boolean
    refracts: boolean
    chromatic: boolean
    filtered: boolean
    holdout: boolean
  }): Promise<unknown>
}

/** The distortion's bind group, after the blend's (`TransmitPipelines.distortion`, `.apply`), and
 *  its bindings: the deferred view on the reflection group's number, which the blend module declares
 *  (`reflectionLightViewWgsl`), then on numbers the reflection group leaves free the opaque depth,
 *  which the accumulation reads, and the offsets, the scene copy and its bilinear sampler, which the
 *  application reads. */
export const DISTORTION_GROUP = 1
export const DISTORTION_BINDINGS = {
  view: REFLECTION_LIGHT_VIEW_BINDING,
  depth: 11,
  offsets: 12,
  scene: 13,
  sampler: 14,
  place: 15,
} as const

/** Whether `device` was granted dual-source blending (`requestExplorerDevice`): a transmissive
 *  layer then blends dual, add and multiply in one pass (`fsTransmitDual`). */
export const dualSource = (device: GPUDevice) => gpuCapsOf(device).dualSource

/** The front stage's pipelines of what a front pass writes (`frontStage.ts`): its three culls, picked by
 *  a plan rank's cull, whether they are compiled, and their compile asked — swapped in as one by a
 *  pass that draws on without them (`compiledOrSwapped`: `pending`, `label`, `prepare`). */
export type FrontStagePipelines = RankedPipelines & {
  readonly ready: boolean
  /** Whether a compile of a cull is in flight: none compiled nor refused of those asked. */
  readonly pending: boolean
  /** The name the compile ledger tracks it under where it is swapped in. */
  readonly label?: string
  ask(): void
  /** Starts the culls' compiles, no frame waiting for them (`PreparedPipeline.start`). */
  start(): void
  prepare(): Promise<unknown>
  /** The second pass's culls of the lit layer a device draws in two (`FRONT_SPLIT_OUTPUTS`,
   *  `splitStage`): the base colour alone, tested equal over the depth the first wrote; none where
   *  one pass holds the layer. Compiled with the set. */
  readonly base?: FrontStagePipelines
}

/** What the layers' mark of the shadow pages is made of, the same for every program of a pass
 *  (`../modules/shadows/pagedShadow/layerMarks/layerMarksStage.ts`, which holds its stages by this record): how the programs cut, the graphs
 *  their items wear, those that move their vertices, and how they read their shadows. */
export type LayerMarkSource = {
  readonly clipping?: Clipping
  readonly graphs: readonly SurfaceProgram[]
  readonly offsets: WpoSet
  readonly translucentShadow: TranslucentShadow
}

/** What a transparent pass compiles per blend variant (`variantOf`: a blending mode in a lighting program): each
 *  variant's pipelines, one per descriptor its `describe` gives, prepared off the frame (`preparedPipeline`).
 *  `precompile` compiles variants without blocking the thread, `ask` compiles them with the frames
 *  waiting (`pipelinesCompiling`); `at` gives a variant's pipeline at `rank` of its descriptors, none
 *  until it is compiled: a pipeline nothing asked is asked by the draw that needs it, which is skipped
 *  meanwhile. */
export interface VariantPipelines {
  at(variant: number, rank: number): GPURenderPipeline | undefined
  precompile(variants: Iterable<number>): Promise<void>
  ask(variants: Iterable<number>): void
}

/** The blend modes' pipelines by variant on `module`, the stage `stage` drawing them, three culls each:
 *  every target of the pass — the translucency or modulation target, the request where `feedback`
 *  writes it —, or with `single` the first alone, the pass under the dual blend holding one attachment,
 *  and with `single` and `feedback` the first and the request; with `depthWrite` the depth of the pixels they draw is written
 *  (the sky meshes' capture, `skyFace`). */
export function modePipelines(
  device: GPUDevice,
  module: GPUShaderModule,
  layout: GPUBindGroupLayout,
  { entryPoint, writeMask }: { entryPoint: string; writeMask: GPUColorWriteFlags },
  feedback: boolean,
  single = false,
  depthWrite = false,
) {
  return pipelinesByVariant(device, (variant) => {
    const mode = variantBlending(variant)!
    const targets = blendTargets(mode, writeMask, feedback)
    return stageDescriptors(
      device,
      module,
      layout,
      {
        module,
        entryPoint,
        constants: {
          ...feedbackConstants(feedback),
          ...blendModeConstant(mode),
          ...blendLightingConstant(variantLighting(variant)),
        },
        targets: single ? targets.slice(0, feedback ? 2 : 1) : targets,
      },
      depthWrite,
      reflectedGroups(device),
    )
  })
}

/** The transparent pass's lazy set: its three culls per variant. A variant's descriptors are described
 *  once, at its first use. */
export function pipelinesByVariant(
  device: GPUDevice,
  describe: (variant: number) => readonly GPURenderPipelineDescriptor[],
): VariantPipelines {
  const byVariant: (readonly ReturnType<typeof preparedPipeline>[] | undefined)[] = []
  const of = (variant: number) =>
    (byVariant[variant] ??= describe(variant).map((descriptor) =>
      preparedPipeline(device, descriptor),
    ))
  return {
    at: (variant, rank) => of(variant)[rank].get(),
    ask(variants) {
      for (const variant of variants) for (const pipeline of of(variant)) pipeline.ask()
    },
    async precompile(variants) {
      await Promise.all(
        [...variants].flatMap((variant) => of(variant).map((pipeline) => pipeline.prepare())),
      )
    },
  }
}

/** Normal in the forward lighting as soon as a transmissive item exists — it draws in it under a diagnostic variant —,
 *  then every variant a non-transmissive item draws (`variantOf`): what the transparent pass compiles up front. A scene of plain glass
 *  compiles that one alone; one with no transparent item compiles no blend program, a variant
 *  asked later compiles at its first draw (`at`). */
export const declaredBlendVariants = (
  items: readonly Pick<BlendGpuItem, 'surface' | 'transmissive'>[],
) => {
  const declared = new Set<number>()
  for (const item of items)
    declared.add(
      item.transmissive
        ? variantOfBlend('normal', 'forward')
        : variantOfBlend(item.surface.blending ?? 'normal', blendLightingOf(item)),
    )
  return [...declared].sort((a, b) => a - b)
}

/** The blend pass's pipelines by plan rank — variant rank × 3 + cull rank, then the transmissive
 *  items' three (`plan/plan.ts`) —: each mode's three culls, and its `TransmitPipelines`. */
export interface BlendModePipelines extends RankedPipelines {
  /** The display mask's, whose target is attachment `slot` (`routedPipelines.ts`). */
  readonly mask: RankedPipelines & { slot: number }
  /** The front stage's of what a front pass writes (`FrontOutputs`), one set each, every program's
   *  the same (`frontPass.ts`); with `cut`, the variant that cuts the water's surface inside an exclusion volume (the programs of a world that holds one);
   *  with `shaded`, the variant whose lit fragments that do not reflect write their normal too (`createFrontStages`). */
  front(outputs: FrontOutputs, cut?: boolean, shaded?: boolean): FrontStagePipelines
  /** The radiance mark stage's, every program's the same (`radianceMark.ts`). */
  readonly radianceMark: FrontStagePipelines
  /** What the mark of the shadow pages the layers read is made of (`LayerMarkSource`), every program's the same. */
  readonly layerMarks: LayerMarkSource
  /** The translucent object shadows' depth stage's, every program's the same (`../modules/shadows/perObject/objectShadowDepths.ts`). */
  readonly objectShadow: FrontStagePipelines
  /** Whether that stage is the variant that does not draw the water's surface inside an exclusion volume (its pass binds the volumes' table in the water group). */
  readonly objectShadowCut: boolean
  /** The variant the programs were made for (`BlendVariant`), the verdict `followBlendWorld` compares with the world; its object shadow switch asked is whatever the device grants. */
  readonly world: BlendVariant
  /** Whether a graph of the programs reads what a copy of a model's instances carries (`readsCopies`): every program then reads the items'
   *  copies' records (`blendItemWords`), which the records are laid out for. */
  readonly copies: boolean
  /** How the programs read their object's shadow where the device grants it: the layouts the pass binds are those of the variant's verdict (`blendLayoutsFor`). */
  readonly objectShadowRead?: ObjectShadowAtlasRead
  /** What the program draws its transmissive items with, none in a scene that transmits nothing
   *  or under a diagnostic variant (`TransmitPipelines`). */
  readonly transmission?: TransmitPipelines
  /** What the program draws its thin water with, none in a scene with no water
   *  (`WaterPipelines`). */
  readonly water?: WaterPipelines
  /** The colour and modulation passes under the dual blend, where the transmissive items blend dual
   *  (`createDualPasses`). */
  readonly dualPasses?: DualPasses
  /** The ids of the graph programs its modules hold the functions of (`programOf`, `blendGraphs`): a
   *  surface whose graph is none of them is drawn by a program built again (`grantGraphs`). */
  readonly graphs?: readonly number[]
  /** The clocks those graphs read (`blendGraphsAnimated`), worked out as they are built: an image
   *  reads this word, never the programs. */
  readonly graphClocks?: number
  /** The clocks the outputs of those graphs the translucent object shadow's depth stage reads move with (`objectShadowClocks`), worked
   *  out as they are built: an image reads this word, never the programs. */
  readonly shadowClocks?: number
  /** What its modules' vertex stage reads (`VertexReads`): the clouds' shade and, for the surfaces whose
   *  material has `cloudFog`, the cloud image, and the fog per vertex (`fogVertexOf`): a surface of
   *  that kind drawn by a program that does not read it is drawn by one built again (`grantGraphs`). */
  readonly reads?: VertexReads
  /** What its modules' lights were made for (`TranslucentScene`): whether they hold the contact shadows' code, for the
   *  surfaces whose material asks, a surface of that kind drawn by a program that does not being drawn by one built again
   *  (`grantGraphs`). */
  readonly scene?: TranslucentScene
  /** Whether its modules read the translucent light volume, for the surfaces whose material is
   *  lit from it: a surface of that kind drawn by a program that does not is drawn by one built
   *  again (`grantGraphs`). */
  readonly translucentLightVolume?: boolean
  /** What some surface asked of its own about the shadows its fragments read when its modules were
   *  made, which they hold the code of (`translucentShadowOf`): a surface asking more is drawn by a
   *  program built again (`grantGraphs`). */
  readonly translucentShadow?: TranslucentMaterialShadow
  /** The pipelines of the program a frame of the lights' key `key` is lit with, its items `lobed` or not (`drawnWith`): the one that serves
   *  it once ready, else the one the pass drew with last, the one that serves it swapped in where `gate` hears it land. Never none. */
  lit(key: Partial<ContractKey>, lobed: boolean, gate?: LandingGate): BlendModePipelines
  /** The program of `key` as a program swapped in (`compiledOrSwapped`, asked by `askBlendReach`). */
  litSwapped(key: Partial<ContractKey>, lobed: boolean): SwappedProgram
  /** Widens the scope this program is made for by `next` and compiles what it reaches, off the frame and with no frame waiting (`blendCatchUp.prepare`). A layer
   *  joining the session has it all before it does (`prepareBlendGrowth`). */
  prepare(next: ReachedBy): Promise<unknown>
  /** The compile a frame of `key` waits for while no ready program serves it, asked now. */
  litAwaited(key: Partial<ContractKey>, lobed: boolean): Promise<unknown> | undefined
  /** Starts the compile of what a change of the scene or of a setting now reaches (`reach.ts`). */
  reach(next: {
    variants?: readonly number[]
    responsive?: boolean
    refracts?: boolean
    chromatic?: boolean
    filtered?: boolean
    holdout?: boolean
  }): void
  /** The sky meshes' capture's (`encodeSkyMeshFace`): the blends' own stage, each pixel's depth written, asked as the draw reaches
   *  a rank (`drawBlendRuns` counts the slots left waiting for one). */
  readonly skyFace: RankedPipelines
  /** The responsiveness pass's, the layers' marks in their own target (`drawResponsive`). */
  readonly responsive: RankedPipelines
  /** The layers' motion pass's, the motion each layer drew in its own target (`drawLayerMotion`):
   *  compiled at its first image. */
  readonly moved?: RankedPipelines
  /** The stage that collects the layers the pixels sort (`./oit/oitPipelines.ts`), none in a program made without it. */
  readonly oit?: OitPipelines
  /** The alpha holdout's, what each layer leaves of the background visible, in a target of its own
   *  (`drawHoldout`). */
  readonly holdout: RankedPipelines
}

/** What the display-filtered pipelines of a program are made on: their group-0 layout (`blendGroupLayouts`) and the module that goes
 *  with it, asked when one is made. */
export type FilteredProgram = {
  readonly layout: GPUBindGroupLayout
  readonly module: () => GPUShaderModule
}

/** The groups after the blend's of a stage that reads the reflection (`REFLECTION_GROUP`), the
 *  display mask's last where `mask` is given: what `stageDescriptors` is handed by every stage but
 *  the front's and those with groups of their own. */
export const reflectedGroups = (device: GPUDevice, mask?: GPUBindGroupLayout) =>
  mask ? [reflectionForwardLayout(device), mask] : [reflectionForwardLayout(device)]

/** The three cull modes of one fragment stage of the blend module, on the blend bind group layout
 *  then `groups` — the reflection's and the mask's (`reflectedGroups`), a stage's own, or none for
 *  the front stage (`frontStage.ts`) —, `depthWrite` or not, one descriptor per cull mode: what a
 *  blend mode compiles. Same vertex stage, same rank picks the same side. Every stage takes one
 *  translucent depth state — tested near or equal, no bias, the distortion's and the front layer
 *  pass's alike —, so the depth the front stage stores is the one a forward fragment's position
 *  carries, which the front test compares within `FRONT_DEPTH_THRESHOLD` units
 *  (`frontDepthMatches`). The vertex stage is the module's `vertex` entry: every pass's `vs`, the
 *  layers' motion pass's own (`vsMoved`). */
export function stageDescriptors(
  device: GPUDevice,
  module: GPUShaderModule,
  layout: GPUBindGroupLayout,
  fragment: GPUFragmentState,
  depthWrite: boolean,
  groups: readonly GPUBindGroupLayout[],
  depth: Pick<GPUDepthStencilState, 'format' | 'depthCompare'> = {
    format: DEPTH_FORMAT,
    depthCompare: DEPTH_COMPARE_OR_EQUAL,
  },
  label?: string,
  vertex = 'vs',
): GPURenderPipelineDescriptor[] {
  const pipelineLayout = pipelineLayoutOf(device, [layout, ...groups], label)
  return CULL_MODES.map((cullMode) => ({
    ...(label ? { label } : {}),
    layout: pipelineLayout,
    vertex: { module, entryPoint: vertex },
    fragment,
    primitive: { topology: 'triangle-list', cullMode, frontFace: 'ccw' },
    depthStencil: { ...depth, depthWriteEnabled: depthWrite },
  }))
}

/** `stageDescriptors` of a stage that draws no depth, each cull made a pipeline, its layout and
 *  pipelines named `label` where given, its vertex stage the module's `vertex` entry. */
export const cullPipelines = (
  device: GPUDevice,
  module: GPUShaderModule,
  layout: GPUBindGroupLayout,
  fragment: GPUFragmentState,
  groups: readonly GPUBindGroupLayout[],
  label?: string,
  vertex?: string,
) =>
  stageDescriptors(device, module, layout, fragment, false, groups, undefined, label, vertex).map(
    (descriptor) => preparedPipeline(device, descriptor),
  )

/** The pipelines of a pass the image can go without, by a plan rank's cull of `culls`: the cull's once
 *  compiled, none before — its compile started off the frame (`PreparedPipeline.start`), no frame
 *  waiting for it, the pass's draws of that rank left out meanwhile (`BlendRuns.waiting`); `start`
 *  starts every cull ahead of the first image that draws them. Every rank `drawn` refuses is skipped. */
export const startedRanked = (
  culls: () => readonly PreparedPipeline<GPURenderPipeline>[],
  drawn?: (rank: number) => boolean,
): RankedPipelines => ({
  at: (rank) => {
    const cull = culls()[cullOf(rank)]
    return cull.start().ready ? cull.get() : undefined
  },
  ...(drawn && { skips: (rank: number) => !drawn(rank) }),
  start: () => {
    for (const cull of culls()) cull.start()
  },
})

/** The pipeline of a stage both kinds of layer draw (request, responsiveness, holdout) by a plan
 *  rank: `transmitted`, the transmissive stage's where the rank is a transmissive one, else the
 *  blends' `blends`. */
export const ofLayerKind = (
  transmitted: ((rank: number) => GPURenderPipeline | undefined) | undefined,
  blends: (rank: number) => GPURenderPipeline | undefined,
): Pick<RankedPipelines, 'at'> => ({
  at: (rank) => (transmitted && transmitsRank(rank) ? transmitted(rank) : blends(rank)),
})
