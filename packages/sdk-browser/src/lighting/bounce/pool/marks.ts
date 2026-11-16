/** THE MARKS OF THE CELLS AN IMAGE READS, as the probe pool takes them (`modules/bounce/pool/pool.ts`): the shapes the passes that mark
 *  — the image's surfaces, the translucent surfaces, the translucent light volume, the strands, the eye — fill, the
 *  surface they are gathered in and the pool's statistics the debug views print. No kernel. */
import type { TranslucentMarkSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'

/** A mark a pass of the engine adds to the surfaces' (`MarkSurface.markers`): `mark` runs beside them in the bounce pass, with the levels'
 *  uniform and the bitmap they fill. */
export interface PoolMarker {
  mark(pass: GPUComputePassEncoder, grid: GPUBuffer, marks: GPUBuffer): void
}

/** The translucent surfaces' mark of the cells they read (`./translucentMark.ts`): `mark` encodes, in the image's encoder, the pass that draws
 *  their meshes and marks the bitmap `marks` of the levels' uniform `grid` from their fragments — after the bitmap is cleared and before
 *  the pool's kernels, which are a compute pass of their own. */
export interface TranslucentMarker {
  mark(
    encoder: GPUCommandEncoder,
    grid: GPUBuffer,
    marks: GPUBuffer,
    settings: TranslucentMarkSettings,
  ): void
}

/** The view probes the last image cast, whose records the pool marks the cells they stand in from (`MARK_PROBES_SHADER`): the atlas
 *  of their points, the buffer that holds the count of the adaptive ones placed, the uniform ones' count, the
 *  most adaptive ones the atlas holds, and the atlas's extent in probes. */
export interface MarkProbes {
  info: GPUTextureView
  counts: GPUBuffer
  uniform: number
  maxAdaptive: number
  tilesX: number
  rows: number
}

/** What the pool marks the cells from: the image's depth, the view's uniform, the size it was
 *  drawn at and, where the last image cast view probes, those. Filled in place each image. */
export type MarkSurface = {
  depth: GPUTextureView | undefined
  view: GPUBuffer | undefined
  size: [number, number]
  /** The view probes the last image cast, none where it cast none. */
  probes: MarkProbes | undefined
  /** The marks the engine's other passes add (the translucent light volume's, `modules/bounce/translucentBounce/marker.ts`), none while they have none. */
  markers: readonly PoolMarker[]
  /** The translucent surfaces' mark, none while the scene draws none. */
  translucent: TranslucentMarker | undefined
}

/** No marker. */
export const NO_MARKERS: readonly PoolMarker[] = []

/** A surface with nothing in it yet. */
export const createMarkSurface = (): MarkSurface => ({
  depth: undefined,
  view: undefined,
  size: [0, 0],
  probes: undefined,
  markers: NO_MARKERS,
  translucent: undefined,
})

/** What the last statistics that came back say of the pool (`POOL_WORK`): the probes alive, those that hold nothing yet, those not traced
 *  since the lights last changed, the marks refused for want of a probe (in all), the probes the last pass queued and the cells it marked. `reads` counts the
 *  statistics that came back. */
export interface PoolStats {
  reads: number
  live: number
  unfilled: number
  refreshing: number
  refused: number
  queued: number
  marked: number
}
