// What the ambient occlusion's stop gives back of a session (`PassSlotCode.release`), each GPU
// resource retired with the image that may still name it; a view's own share is `frame.ts`'s
// (`releaseOcclusionView`), which an image of a view with the module off gives back too.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { releaseOcclusionView } from './frame.ts'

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
