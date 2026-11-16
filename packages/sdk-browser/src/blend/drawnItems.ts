/**
 * THE ITEMS THE TRANSPARENT PASS DRAWS: every item of the session (`state.ts`, `blendGpu`) but those
 * a class move retired (`BlendGpuItem.retired`), which the one home of that flag counts as it
 * retires them and draws them again (`../placement/append/classMoveParked.ts`). With none, the pass
 * is off: no image prepares it (`prepareBlend`), and what reads only its items — a face of the sky
 * meshes waiting for its plan, the translucency's global illumination volume — is as in a session
 * that never held a blend. Types alone are imported: any module reads it, whatever it loads.
 */
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { WebgpuBlendState } from './state.ts'

/** How many items the transparent pass draws: those of the session no class move retired. */
export const drawnBlendItems = ({
  blendGpu,
  retiredItems,
}: Pick<WebgpuBlendState, 'blendGpu' | 'retiredItems'>) => blendGpu.length - retiredItems

/**
 * The transparent pass turned off: a class move retired the last item it drew. What its readers
 * take from then on is what a session that never held a blend leaves them, set once, at the turn:
 * no run (`runCount`, which the water and the translucent light volume read besides the pass), and a
 * front layer no image's pass drew — its stamps zero, as before any (`frontStamp`) —, so that
 * neither this image nor the page marking that reads the image before's (`markingFrontLayer`) takes
 * the last blended front depth; every other reader of the layer takes it only where this very
 * image's pass drew it. Its textures stay at the size the scene's blends asked (`sceneBlends`) for
 * the move back, which draws at the next image: sized down, the frame's whole set of targets would
 * be made again at each move out and each move back (`targetsHold`).
 */
export function transparentPassOff(rt: Pick<WebgpuPagesRuntime, 'gpu' | 'blendState'>) {
  rt.blendState.runCount = 0
  const front = rt.gpu.reflection?.front
  if (front) front.drawn = front.reflected = front.surfaced = 0
}
