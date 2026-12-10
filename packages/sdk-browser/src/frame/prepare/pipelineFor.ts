import { BASE_SLOTS, CULL_BINS } from '../../visibility/bins/contract.ts'
import type { WebgpuPagesCore } from '../backend/runtime.ts'
import { drawnRaster } from '../render/clippedRaster.ts'

/** The pipelines by face mode: both halves — the cut's main pass and its post pass — and every
 *  coplanar layer draw with them (`GpuBins`). */
const VIS_SLOTS = ['visPipelineBack', 'visPipelineNone', 'visPipelineFront'] as const

/** Pipeline of an indirect slot: its bin's face mode's in the set the drawn view draws with (`drawnRaster`), whatever
 *  its layer — a layer is its clusters' own depth units (`page.depthBias`). A cutout slot draws with it, an opaque one with its twin, a
 *  voxel one with its voxel twin, an opaque or a cutout one of layer 0 with its own-depth twin where
 *  made (`drawVis`). */
export function visSlotPipeline(rt: WebgpuPagesCore, slot: number) {
  return drawnRaster(rt)[VIS_SLOTS[(slot % BASE_SLOTS) % CULL_BINS]]
}
