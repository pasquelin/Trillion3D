// The engine's maps let go (`EngineVsm`, `engineVsm.ts`): every part of their set given back
// (`../setHeld.ts`), with their mask and readbacks — what the session's close and the plan call,
// whatever the maps draw. No pass.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  releaseVsmHairProjection,
  releaseVsmInvalidation,
  releaseVsmOcclusion,
  releaseVsmPageManagement,
  releaseVsmProjection,
  releaseVsmRender,
  releaseVsmThrottle,
} from '../setHeld.ts'
import type { EngineVsm } from '../../../../modules/shadows/vsm/frame/engineVsm.ts'
import { destroyMask } from './vsmMask.ts'

export function destroyEngineVsm(vsm: EngineVsm) {
  vsm.marking.destroy()
  vsm.feedback.destroy()
  releaseVsmRender(vsm.res)
  releaseVsmPageManagement(vsm.res)
  releaseVsmOcclusion(vsm.res)
  releaseVsmInvalidation(vsm.res)
  releaseVsmProjection(vsm.res)
  releaseVsmHairProjection(vsm.res)
  releaseVsmThrottle(vsm.res)
  vsm.res.destroy()
  vsm.lightIds.destroy()
  vsm.directionalIds.destroy()
  destroyMask(vsm.mask)
  vsm.statsReadback.destroy()
  vsm.accumulate.destroy()
}

/** Frees the maps `lights` hold and forgets them: the next frame that shadows makes them anew,
 *  their cache restarted. */
export function releaseEngineVsm(lights: WebgpuPagesRuntime['lights']) {
  if (lights.vsm) destroyEngineVsm(lights.vsm)
  lights.vsm = undefined
}
