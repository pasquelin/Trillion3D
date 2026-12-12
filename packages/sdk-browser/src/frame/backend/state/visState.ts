// THE VISIBILITY STATE A RUNTIME STARTS WITH (`WebgpuVisState`, `./vis.ts`): every field empty or at its first value,
// grouped as the state is — the classes worn, the graphs' rasters, the decode of the visible clusters.
import { createCopyMoves } from '../../../placement/copyMoves.ts'
import { createMaterialTable } from '../../../materials/table/materialTable.ts'
import { SHADE_UNIFORM_WORDS } from '../../../visibility/shader/request.ts'
import { MAX_DRAW_SLOTS } from '../../../visibility/bins/contract.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { RenderBundles } from '../../../gpu/core/renderBundles.ts'
import { createPresentClasses } from '../../../gpu/core/presentClasses.ts'
import { NO_RASTERS, noRefusals } from '../../../materials/graph/graphRasters.ts'
import { createGraphFrame } from '../../render/graphFrame.ts'
import { createRootOffsets } from '../../render/rootOffsets.ts'
import type { WebgpuVisState } from './vis.ts'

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
