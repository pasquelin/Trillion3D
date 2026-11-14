import type { GpuCut, GpuSelection, SelectionSubmission, SelectionUniforms } from './selection.ts'

/** A view's cut beside the main one, on the selection's own tables (`../../geometry/dag/aside.ts`). */
export type AsideCut = Pick<GpuSelection, 'encodePost' | 'bindPyramid'> & {
  /** Cuts `uniforms` into `shared`, the view's command buffer: its mask for this image, and its
   *  two lists read back into the view's own slot once the returned callback says the buffer was
   *  queued. A cut whose `uniforms.occlusion` runs two passes encodes its main pass alone, as the
   *  main view's: its post pass and its lists' copy follow in `encodePost`. `undefined` when no cut
   *  runs — the selection released or dead —: the view keeps its image. While its tables are made
   *  again it cuts on those in place, read back by none (`../../geometry/dag/queueGrowth.ts`). */
  dispatch(uniforms: SelectionUniforms, shared: GPUCommandEncoder): SelectionSubmission | undefined
  /** The view's last readback, a new object per readback; null before the first. */
  peek(): GpuCut | null
  /** Resolves once every readback in flight landed and the tables' growth in flight is made, with
   *  the last readback. */
  flush(): Promise<GpuCut | null>
  dispose(): void
}
