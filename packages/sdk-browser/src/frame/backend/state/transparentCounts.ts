import type { WebgpuPagesRuntime } from '../runtime.ts'
import { drawnBlendItems } from '../../../blend/drawnItems.ts'

/** The record every read of the counts writes into: each reader takes its numbers at once. */
const counts = {
  candidates: 0,
  visibleMeshes: 0,
  frustumRejected: 0,
  drawCalls: 0,
  submittedTriangles: 0,
}

/** The transparent pass's counts of the frame: the surfaces it weighed — those it draws, none a
 *  class move retired (`drawnBlendItems`) —, those in view, the ones the frustum turned away, the
 *  draws and the triangles it sent. The one record the trace of the pass, the cost audit and the
 *  frame's metrics read, each at once: written in place, so a read makes none. */
export function transparentCounts({
  blendState,
  run,
}: Pick<WebgpuPagesRuntime, 'blendState' | 'run'>) {
  // The scene's list is the draw list (`visibleBlend`), every item of the session in it: those
  // weighed are those in view, those drawn.
  const drawn = drawnBlendItems(blendState)
  counts.candidates = counts.visibleMeshes = drawn
  counts.frustumRejected = run.blendFrustumRejected
  counts.drawCalls = run.blendDrawCalls
  counts.submittedTriangles = run.blendSubmittedTriangles
  return counts
}
