// THE SORTED TRANSLUCENCY'S RELEASE (`PassSlotCode.release`): what its code holds of a session given
// back, every view's, retired with the image that may still name it — the module's stop
// (`Engine.releasePassSlot`), and the session's close once its views let theirs go
// (`releaseSlotsHeld`). The combination's pipelines on the session's handle of the device stay with
// it, found made by the next image that sorts; the stage that collects is the blend programs'.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { disposeOitDebug } from '../../blend/oit/oitDebug.ts'
import { releaseOitView } from './oitResources.ts'

/** The sorted translucency's stop: all the session `rt` holds of its code given back — each view's
 *  buffers, ask, demand and parameters (`releaseEveryView` over `releaseOitView`: the drawn one, the
 *  main one and those drawn beside it) and the copy of the cursor's pixel its passes made for the
 *  debug figures (`disposeOitDebug`) —, each retired with the image that may still name it. Whether
 *  it held any: the image after is then drawn again. */
export function releaseSortedTranslucency(rt: WebgpuPagesRuntime) {
  const held = releaseEveryView(rt, releaseOitView)
  return disposeOitDebug(rt) || held
}
