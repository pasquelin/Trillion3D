import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { previousViewProjectionOf } from '../../../frame/backend/state/previousCamera.ts'
import { temporalActive } from '../../../post/taa/frameState.ts'
import { sameValues } from '../../../../../math/src/matrix/matrixElements.ts'

/**
 * Whether the uniform probes take their own pixels' surfaces in this image (`spStayingPixel`): a still view at the jitter's first phase
 * (the temporal pass's `sample` zero, the one it is held on), or at each image where none turns. Two worlds that reached one still view
 * place their probes alike from it on. In motion no image is held: a probe follows the surface it stood on, whatever the phase, or the
 * light of a silhouette would jump from one surface to the other as the view moves.
 */
export function canonicalJitter(rt: WebgpuPagesRuntime) {
  if (!sameValues(previousViewProjectionOf(rt), rt.run.gate.cam.viewProjection)) return false
  const taa = rt.gpu.temporal?.frame
  return !temporalActive(taa) || taa!.sample === 0
}
