import { createCopyMoves, type CopyMoves } from '../../../placement/copyMoves.ts'
import type { SessionCoplanar } from '../../../placement/coplanar/sessionCoplanar.ts'
import { createMaterialTable, type MaterialTable } from '../../../materials/table/materialTable.ts'
import type {
  DeformationCode,
  DeformationCompute,
  DeformedEntries,
  SessionDeformation,
} from '../../../modules/deformation/engine.ts'
import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'
import { SHADE_UNIFORM_WORDS } from '../../../visibility/shader/request.ts'
import type { GpuHiz } from '../../../visibility/hiz/gpu/types.ts'
import type { ReflectionPipelines } from '../../../modules/reflections/engine.ts'
import type { GpuRaster } from '../../../visibility/raster/raster.ts'
import { MAX_DRAW_SLOTS } from '../../../visibility/bins/contract.ts'
import type { BinStages, GpuBins } from '../../../visibility/bins/bins.ts'
import type { GpuDecode } from '../../../visibility/decode/decode.ts'
import type { ClusterMeasure } from '../../../geometry/dag/info/measure.ts'
import type { WebgpuTileStreamer } from '../../../materials/virtual/streamer/streamer.ts'
import {
  createWebgpuBindIdentity,
  type WebgpuBindIdentity,
} from '../../../gpu/bind/bindIdentity.ts'
import { RenderBundles } from '../../../gpu/core/renderBundles.ts'
import { createPresentClasses } from '../../../gpu/core/presentClasses.ts'
import type { GeometryBlock } from '../../../geometry/rows/page/pageRowMaterial.ts'
import type { VertexPool } from '../../../geometry/pages/pool/geometryPool.ts'
import type { prepareWebgpuGeometry } from '../../../geometry/pages/pool/geometryPrepare.ts'
import type { BlendModePipelines } from '../../../blend/stagePipelines.ts'
import type { PresentClasses } from '../../../gpu/core/presentClasses.ts'
import type { ShadeBins } from '../../../materials/classes/shadeBins.ts'
import type { VoxelSteps } from '../../../visibility/passes/voxelSteps.ts'
import type { ShadeClasses } from '../../../visibility/passes/shadePipelines.ts'
import type { VisRaster } from '../../../visibility/passes/pipelines.ts'
import type { Clipping } from '../../../gpu/core/clipDistances.ts'
import type { ClosureState } from '../../prepare/closures.ts'
import type { ShadeCensus } from '../../../visibility/passes/shadeCensus.ts'
import {
  NO_RASTERS,
  noRefusals,
  type GraphRasters,
  type RefusedRasters,
} from '../../../materials/graph/graphRasters.ts'
import { createGraphFrame, type GraphFrame } from '../../render/graphFrame.ts'
import { createRootOffsets, type RootOffsets } from '../../render/rootOffsets.ts'
import type { FeedbackAside } from '../../prepare/feedbackVariant.ts'
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'

/** The visibility raster's pipelines by face mode and what owns their twins: the session's set, or one made apart. */
export type VisRasterSet = Pick<
  WebgpuVisState,
  'visPipelineBack' | 'visPipelineNone' | 'visPipelineFront' | 'raster'
>

/** A set of the raster's pipelines made apart to cut at a view's plane (`WebgpuVisState.clipped`). */
export interface ClippedRaster {
  readonly clipping: Clipping
  readonly rasters: WebgpuVisState['rasters']
  made?: VisRasterSet
  /** Its refusal, where the device refused it: for good (`final`: asked again only over other graph outputs), or the
   *  try again its wait calls (held here: the wait holds it weakly, `retryAfter`). */
  refused?: { readonly final: boolean; readonly retry?: () => void }
}

/** GPU resources of the visibility-buffer path: raster and shade pipelines, their bind groups, the
 *  concatenated geometry, the page table and the material atlases. */
export interface WebgpuVisState {
  /** Deformation's code, loaded by a session that deforms
   *  (`../../../modules/deformation/prepare.ts`). */
  deformationCode?: typeof DeformationCode
  deformationCompute?: DeformationCompute
  pooledDeformation?: { table: GPUBuffer; count: number }
  /** The transparent clusters' deformation rows (`../../../modules/deformation/blendedRows.ts`). */
  deformedEntries?: DeformedEntries
  /** An opaque cluster has shown a surface as-is: the image's flags are read (`../../../geometry/cluster/infoWrite.ts`). */
  asIsShown: boolean
  visTexture: GPUTexture | undefined
  visView: GPUTextureView | undefined
  visPipelineBack: GPURenderPipeline | undefined
  visPipelineNone: GPURenderPipeline | undefined
  visPipelineFront: GPURenderPipeline | undefined
  /** What owns those pipelines and holds their twins, the session's own (`VisRaster`). */
  raster: VisRaster | undefined
  /** The same pipelines made for a view that cuts at its plane while the session's do not — a planar
   *  mirror's (`../../render/clippedRaster.ts`) —: how they cut, the graph outputs they were made over, and
   *  the set once it landed; none before a mirror asks for them. */
  clipped: ClippedRaster | undefined
  /** The resolve's pipeline of each class (`../../../visibility/passes/shadePipelines.ts`): the scene's
   *  classes at preparation, and any class a material changed into since, asked before the image
   *  that draws it. */
  shadeClasses: ShadeClasses | undefined
  /** The classes of the scene's surfaces, taken again once what they read moved
   *  (`../../../visibility/passes/shadeCensus.ts`). */
  shadeCensus: ShadeCensus | undefined
  /** What the closures per pixel were last worked out from: the census read, the settings, and the result
   *  (`../../prepare/closures.ts`). */
  closures?: ClosureState
  /** Classes the resident clusters wear (`../../../materials/classes/materialPasses.ts`), and those of
   *  them the tessellation takes (`../../../visibility/tessellation/prismFrame.ts`). */
  presentClasses: PresentClasses
  /** The classes of the resident clusters a view draws: those of the present ones one placement of
   *  which is neither parked nor hidden (`../../../geometry/cluster/shownPrimitives.ts`). */
  drawnClasses: PresentClasses
  /** The classes a capture of the imprints shades: the present ones and those of the blended clusters the imprints draw (`drawsIntoImprints`). */
  imprintClasses: PresentClasses
  displacedClasses: PresentClasses
  /** The clocks the raster outputs of the resident casters' graphs read, as a tally of the masks
   *  (`timeReadOf`) their clusters wear (`../../../geometry/cluster/clusterResidency.ts`,
   *  `rasterClocksOf`), those one placement of which the maps draw — not parked
   *  (`../../../geometry/cluster/shownPrimitives.ts`): what the shadow maps draw of them moves with,
   *  read by the distant lights' watch (`../../../modules/shadows/pagedShadow/frame/distantFollow.ts`). */
  casterClocks: PresentClasses
  /** The clocks the last image's drawn clusters move with (`timeReadOf`), 0 for none: those the graphs of the classes the views draw
   *  read (`drawnClasses`, `readsTime`) and those the casters' raster outputs read (`casterClocks`) — a caster hidden while it casts
   *  moves its shadow alone. The image is drawn again where one moved (`clockMoves`), and the imprints with it. */
  graphsAnimated: number
  /** The graph masks and offsets the session's modules are made with (`maskSets.ts`, `wpoSets.ts`):
   *  the programs its surfaces wear, held at its open (`../../prepare/visibility.ts`), none until it
   *  prepares; the temporal pass makes its own over the same ones. */
  rasters: GraphRasters
  /** The set made aside once a graph joined after the session opened, while every reader's programs
   *  over it compile, `rasters` drawn meanwhile; none while none is made
   *  (`../../prepare/lateGraphs.ts`). */
  rastersAside: GraphRasters | undefined
  /** The modules made aside over `rastersAside`, then swapped in, while it runs — the waits of its
   *  refusals that may pass among it (`../../prepare/lateGraphs.ts`). */
  rasterRebuild: Promise<void> | undefined
  /** The outputs whose modules the device refused to make, alone for good or together until a set
   *  swapped in brings an output the set in place then lacked (`RefusedRasters`,
   *  `../../prepare/lateGraphs.ts`): no set made meanwhile holds one, none starts a rebuild for
   *  one; a record held for one ends its hold on the values it wore, and an object that wears one
   *  is refused its entry. */
  rastersRefused: RefusedRasters
  /** The clocks and the camera of the image the rasters read (`../../render/graphFrame.ts`). */
  graphFrame: GraphFrame
  /** What each root's object says of its surfaces' offsets, by rank (`../../render/offsetReach.ts`). */
  rootOffsets: RootOffsets
  /** The coplanar layers of the placements (`../../../placement/coplanar/sessionCoplanar.ts`), made at the first upload of
   *  the placements' records. */
  coplanar?: SessionCoplanar
  /** The image's pixels sorted by class, each class's bin (`../../../materials/classes/shadeBins.ts`). */
  shadeBins: ShadeBins | undefined
  /** The voxel trace's counters the resolve binds (`../../../visibility/passes/voxelSteps.ts`). */
  voxelSteps: VoxelSteps | undefined
  /** Whether the resolve and blend pipelines in place write the texture feedback: the drawn
   *  view then has its target (`../../prepare/feedbackVariant.ts`). */
  writesFeedback: boolean
  /** The other variant, while it compiles for a scene whose textures came or went. */
  feedbackAside?: FeedbackAside
  /** Whether the resolve pipelines in place write the emission-and-occlusion layer: the drawn
   *  view's surfaces then have it (`../../prepare/emissiveAoLayer.ts`). */
  writesEmissiveAo: boolean
  /** Set once an opaque row's surface can emit or occlude (`surfaceEmitsOrOccludes`): from then on
   *  the image writes the layer. Never unset, as `asIsShown`. */
  emissiveAoShown: boolean
  /** The keys of the graph classes the path tracer shades its hits with and the resolve may not hold (a blended surface's graph): kept from release while the tracer places them. */
  pathTracedClasses: readonly number[]
  gpuHiz: GpuHiz | undefined
  /** The reflection's trace kernels, made by the traced reflections' code with the Hi-Z at the
   *  preparation (`makeReflectionKernels`), else asked by it once it arrived (`askReflectionKernels`,
   *  `../../../modules/reflections/reflectionStages.ts`): none before. */
  reflectionPipelines: ReflectionPipelines | undefined
  /** The visibility buffer both rasters write and the software raster
   *  (`../../../visibility/raster/raster.ts`). */
  gpuRaster: GpuRaster | undefined
  /** One more than the scene's deepest coplanar layer; 1 when there is none. */
  drawLayerSlots: number
  visBindGroupLayout: GPUBindGroupLayout | undefined
  visUniform: GPUBuffer | undefined
  /** Zeros, bound where a pass has nothing to read (`../../../visibility/passes/shaders.ts`), one
   *  placement's record long, the widest element it stands in for: a read past it is zero as well. */
  zeroRows: GPUBuffer | undefined
  // The textured forward pipelines share the visibility path's atlases and fall with it.
  blendBindGroupLayout: GPUBindGroupLayout | undefined
  blendPipelines: BlendModePipelines | undefined
  /** The stages of the bins for the layers the session draws (`../../../visibility/bins/bins.ts`),
   *  the bins sized by the cut's list of visible clusters, the decode of that list
   *  (`../../../visibility/decode/decode.ts`) and the measure of the clusters' edges
   *  (`../../../geometry/dag/info/measure.ts`). */
  binStages: BinStages | undefined
  gpuBins: GpuBins | undefined
  gpuDecode: GpuDecode | undefined
  /** The decode of a session that draws copies of models' instances (`createGpuDecode`, `copies`),
   *  made — its compile begun — once the copies' family arrived, ahead of the first copy; run in
   *  place of `gpuDecode` once the session draws one (`drawsCopies`) and it is compiled. */
  gpuCopyDecode: GpuDecode | undefined
  /** Whether the session draws a copy of a model's instances, from the first record of a copy made
   *  (`placementSource`) or the first transparent item of one written (`writeItemCopy`) on: what
   *  chooses the copies' variants — the decode, the scene trace's copy words, the path tracer's hits.
   *  A session that never draws one runs none of them. */
  drawsCopies: boolean
  /** Whether the session draws a copy of a model's instances that fades (a fade group in its
   *  placement's record, `perInstanceFadeAmount`), from the first record of one made
   *  (`placementSource`) on: what chooses the culls' variants that measure such a copy at its whole
   *  copy's centre — the cut's, the placement tree's leaves', the sun's casters' and the scene
   *  trace's (`../../../geometry/dag/shader/copyCullWgsl.ts`). A session that draws no copy that
   *  fades culls as it did before copies. */
  fadesCopies: boolean
  /** The ranks whose copy's data moved since the session drew copies, which the scene trace's copy
   *  words follow (`../../../placement/copyMoves.ts`). */
  copyMoves: CopyMoves
  clusterMeasure: ClusterMeasure | undefined
  /** The placements' records and the deformed results of their pages, as the decode reads them
   *  (`../../../geometry/dag/info/placementInfoLayout.ts`, `../../render/placementTables.ts`). */
  placementGpu:
    | {
        buffer: GPUBuffer
        outputs: GPUBuffer
        /** The copies' fade groups (`../../render/placementTables.ts`), once the session draws a
         *  copy: none before. */
        fades?: GPUBuffer
      }
    | undefined
  /** The resolve's module the classes are made over: the other feedback variant takes its pipelines
   *  over it (`followFeedback`), the override alone differing. */
  shadeModule: GPUShaderModule | undefined
  shadeBindGroupLayout: GPUBindGroupLayout | undefined
  shadeBindGroup: GPUBindGroup | undefined
  // The raster slots' groups, built from buffers that outlive the frame, so a frame never rebuilds
  // a bind group; the software raster holds its own (`../../../visibility/raster/bindings.ts`).
  visSlotGroups: Array<GPUBindGroup | undefined>
  /** Moved each time the slot groups are voided: what the slot bundles are keyed by. */
  visGroupsRevision: number
  /** What those groups, and the resolve's, currently name: a moved identity voids them. */
  visIdentity: WebgpuBindIdentity
  /** The render bundles of the raster's slot draws — main pass's half then post pass's
   *  (`../../../visibility/passes/drawVis.ts`): recorded again only when what decides their commands
   *  moved. */
  visBundles: [RenderBundles, RenderBundles]
  shadeIdentity: WebgpuBindIdentity
  concatPos: GPUBuffer | undefined
  concatUv: GPUBuffer | undefined
  /** The normal atlas's view (`../../../gpu/core/floatAtlas.ts`). */
  concatNrm: GPUTextureView | undefined
  /** The pool those three buffers are (`../../../geometry/pages/pool/geometryPool.ts`). */
  vertexPool: VertexPool | undefined
  /** Draws the pool again for what a source added to the session brings (`prepareWebgpuGeometry`). */
  extendGeometry: ReturnType<typeof prepareWebgpuGeometry>['extendGeometry'] | undefined
  /** The frame's decoded clusters (`PageInfo`), one for each record of the cut's list of visible
   *  clusters, written by the decode (`../../../visibility/decode/decodeWgsl.ts`); every pass binds it
   *  whole. */
  pageTable: GPUBuffer | undefined
  shadeUniform: GPUBuffer | undefined
  /** Virtual textures: the two pools, their page tables, image feedback. */
  textures: WebgpuTileStreamer | undefined
  mapsSampler: GPUSampler | undefined
  shadeUniPacked: Float32Array<ArrayBuffer>
  visUniPacked: Float32Array<ArrayBuffer>
  geometryBlocks: Map<Geometry['attributes'], GeometryBlock>
  /** The session's GPU deformation, its records in the float pool's tail. */
  deformation: SessionDeformation | undefined
  mapLayer: Map<Texture, number>
  dataLayer: Map<Texture, number>
  /** The surfaces' records every pass reads (`../../../materials/table/materialTable.ts`). */
  materialTable: MaterialTable
}

/** The classes the resident clusters wear and the clocks they move with, none yet
 *  (`WebgpuVisState.presentClasses` and the five after it). */
const classState = () => ({
  presentClasses: createPresentClasses(),
  drawnClasses: createPresentClasses(),
  imprintClasses: createPresentClasses(),
  displacedClasses: createPresentClasses(),
  casterClocks: createPresentClasses(),
  graphsAnimated: 0,
})

/** What the graphs' rasters hold, empty (`WebgpuVisState.rasters` and the seven after it). */
const graphState = () => ({
  rasters: NO_RASTERS,
  rastersAside: undefined,
  rasterRebuild: undefined,
  rastersRefused: noRefusals(),
  graphFrame: createGraphFrame(),
  rootOffsets: createRootOffsets(),
})

/** What the decode of the visible clusters holds, none made yet (`WebgpuVisState.binStages` and the
 *  eight after it): the bins' stages and the bins, the decode and its variant for copies with what
 *  chooses it — no copy drawn, none moved —, the measure of the clusters' edges and the placements'
 *  records. */
const decodeState = () => ({
  binStages: undefined,
  gpuBins: undefined,
  gpuDecode: undefined,
  gpuCopyDecode: undefined,
  drawsCopies: false,
  fadesCopies: false,
  copyMoves: createCopyMoves(),
  clusterMeasure: undefined,
  placementGpu: undefined,
})

export function createWebgpuVisState(): WebgpuVisState {
  return {
    asIsShown: false,
    visTexture: undefined,
    visView: undefined,
    visPipelineBack: undefined,
    visPipelineNone: undefined,
    visPipelineFront: undefined,
    raster: undefined,
    clipped: undefined,
    shadeClasses: undefined,
    shadeCensus: undefined,
    ...classState(),
    ...graphState(),
    shadeBins: undefined,
    voxelSteps: undefined,
    writesFeedback: true,
    writesEmissiveAo: true,
    emissiveAoShown: false,
    pathTracedClasses: [],
    gpuHiz: undefined,
    reflectionPipelines: undefined,
    gpuRaster: undefined,
    drawLayerSlots: 1,
    visBindGroupLayout: undefined,
    visUniform: undefined,
    zeroRows: undefined,
    blendBindGroupLayout: undefined,
    blendPipelines: undefined,
    ...decodeState(),
    shadeModule: undefined,
    shadeBindGroupLayout: undefined,
    shadeBindGroup: undefined,
    visSlotGroups: new Array(MAX_DRAW_SLOTS).fill(undefined),
    visGroupsRevision: 0,
    visIdentity: createWebgpuBindIdentity(),
    // Two keys each: a tested half compacted or not.
    visBundles: [new RenderBundles(2), new RenderBundles(2)],
    shadeIdentity: createWebgpuBindIdentity(),
    concatPos: undefined,
    concatUv: undefined,
    concatNrm: undefined,
    vertexPool: undefined,
    extendGeometry: undefined,
    pageTable: undefined,
    shadeUniform: undefined,
    textures: undefined,
    mapsSampler: undefined,
    shadeUniPacked: new Float32Array(SHADE_UNIFORM_WORDS),
    visUniPacked: new Float32Array(7 * 64),
    geometryBlocks: new Map(),
    deformation: undefined,
    mapLayer: new Map(),
    dataLayer: new Map(),
    materialTable: createMaterialTable(),
  }
}
