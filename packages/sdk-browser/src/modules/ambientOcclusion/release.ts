// What the ambient occlusion's stop, and a view parked or let go, give back of a session
// (`PassSlotCode.release`, `releaseView`), each GPU resource retired with the image that may still
// name it.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { releaseHairSkyAo } from '../../hair/skyAo/engine.ts'
import { occlusions } from './frame.ts'
import { releaseRayTracedAo } from './rayTraced/rayTracedAoMethod.ts'

/** A view's share of the GPU group as the release reads it: its key, and the strands' view on
 *  which the occlusion's code lays their sky occlusion. */
type ViewShare = { viewKey?: object } & Parameters<typeof releaseHairSkyAo>[0]

/** A view parked or let go (`PassSlotCode.releaseView`), or the module's stop: what the occlusion
 *  holds for the view of `gpu` given back — its state (`occlusions`: its textures, uniforms and
 *  bind groups, the horizon search's history), its ray-traced method's uniforms, groups and
 *  denoiser history, and the strands' sky occlusion its code laid on the view (`releaseHairSkyAo`:
 *  their texture at the occlusion's size, its parameters and group) —, each retired with the image
 *  that may still name it. Whether it held any. A view with no key of its own held no state, and
 *  is given none. */
export function releaseOcclusionView(gpu: ViewShare) {
  const strands = releaseHairSkyAo(gpu)
  if (!gpu.viewKey) return strands
  releaseRayTracedAo(gpu)
  return occlusions.release(gpu) || strands
}

/**
 * The ambient occlusion module stopped (`PassSlotCode.release`): what the session holds of it
 * given back at once, in each of its views — the drawn one, the main one and those drawn beside it
 * (`releaseOcclusionView`) —, made again by the first image that draws the occlusion once the
 * module runs. Also the session's close, once its views let theirs go (`releaseSlotsHeld`), which
 * finds none left. The programs made once on the session's handle of the device stay with it, as
 * before the module: a pipeline holds no target, and the release is the close's too, whose
 * remainder the census pins. Whether it held any.
 */
export const releaseOcclusion = (rt: WebgpuPagesRuntime) =>
  releaseEveryView(rt, releaseOcclusionView)
