import { clampLowWins } from '../../../../../math/src/scalar/reals.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { CURVE_DRAWING_COUNTER_WORDS } from './paramsWgsl.ts'
import { curveDrawingHzbWords } from './hzbWgsl.ts'
import {
  CURVE_DRAWING_BINNER_LAYERS,
  CURVE_DRAWING_CLUSTERS_PER_INSTANCE,
  CURVE_DRAWING_ENTRY_WORDS,
  CURVE_DRAWING_SEGMENT_BYTES,
  type CurveDrawingCommon,
} from './curveDrawingMath.ts'

/** The visible clusters an image may name: a share of the instances', held to what a storage binding of `capBytes` holds. */
export const curveDrawingMaxVisibleClusters = (instanceCount: number, capBytes: number) =>
  clampLowWins(CURVE_DRAWING_CLUSTERS_PER_INSTANCE * instanceCount, 1, Math.floor(capBytes / 8))

/**
 * THE BUFFERS THE CURVE RASTER'S PASSES FILL, for an image of `common`'s size: the counters, the visible instances and the arguments
 * of the dispatch over them, the visible clusters, the binners' counts per tile and layer, the tile data and the binned segments, the
 * compacted segments, their z bins and the raster work, and the pyramid of the scene's furthest depth. `cleared` are those an image
 * empties before it fills them.
 */
export function createCurveDrawingBuffers(
  device: GPUDevice,
  common: CurveDrawingCommon,
  instanceCount: number,
  maxVisible: number,
) {
  const make = (label: string, bytes: number, extra = 0) =>
    device.createBuffer({
      label: `hair curve raster ${label}`,
      size: Math.max(16, bytes),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | extra,
    })
  const tiles = common.binTileRes[0] * common.binTileRes[1]
  const buffers = {
    counters: make('counters', CURVE_DRAWING_COUNTER_WORDS * 4),
    instanceArgs: make('visible instance arguments', 16, GPUBufferUsage.INDIRECT),
    visibleInstances: make('visible instances', instanceCount * 4),
    visibleClusters: make('visible clusters', maxVisible * 8),
    tileSegments: make('tile counts', tiles * common.numBinners * CURVE_DRAWING_BINNER_LAYERS * 4),
    tileData: make('tile data', common.maxTileAllocCount * CURVE_DRAWING_ENTRY_WORDS * 4),
    segmentData: make('binned segments', common.maxSegmentDataCount * CURVE_DRAWING_SEGMENT_BYTES),
    zBinData: make('z bins', common.maxZBinDataCount * 8),
    zBinSegments: make(
      'compacted segments',
      common.maxZBinSegmentDataCount * CURVE_DRAWING_SEGMENT_BYTES,
    ),
    rasterWork: make('raster work', common.maxRasterWorkCount * 8),
    hzb: make(
      'furthest depth',
      curveDrawingHzbWords(common.resolution[0], common.resolution[1]) * 4,
    ),
  }
  return {
    ...buffers,
    /** The buffers an image empties before it fills them. */
    cleared: [buffers.counters, buffers.instanceArgs, buffers.tileSegments, buffers.tileData],
    // Each retired with its bytes: the image being encoded may still name it.
    destroy() {
      for (const buffer of Object.values(buffers)) retire(device, buffer)
    },
  }
}

export type CurveDrawingBuffers = ReturnType<typeof createCurveDrawingBuffers>
