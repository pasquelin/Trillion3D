import type { WebgpuPagesRuntime } from '../runtime.ts'
import { drawnBlendItems } from '../../../blend/drawnItems.ts'

/** The transparent pass's counts of the frame: the surfaces it weighed — those it draws, none a
 *  class move retired (`drawnBlendItems`) —, those in view, the ones the frustum turned away, the
 *  draws and the triangles it sent. The one record the trace of the pass and the frame's metrics
 *  both read. */
export function transparentCounts({
  blendState,
  run,
}: Pick<WebgpuPagesRuntime, 'blendState' | 'run'>) {
  // The scene's list is the draw list (`visibleBlend`), every item of the session in it: those
  // weighed are those in view, those drawn.
  const drawn = drawnBlendItems(blendState)
  return {
    candidates: drawn,
    visibleMeshes: drawn,
    frustumRejected: run.blendFrustumRejected,
    drawCalls: run.blendDrawCalls,
    submittedTriangles: run.blendSubmittedTriangles,
  }
}
