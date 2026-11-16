// The engine's maps let go (`EngineVsm`, `engineVsm.ts`): every part of their set given back
// (`../setHeld.ts`), with their mask and readbacks — what the session's close and the plan call,
// whatever the maps draw. No pass.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { retireOrDestroy } from '../../../../gpu/core/frameRetire.ts'
import {
  releaseVsmHairProjection,
  releaseVsmInvalidation,
  releaseVsmOcclusion,
  releaseVsmPageManagement,
  releaseVsmProjection,
  releaseVsmRender,
  releaseVsmThrottle,
} from '../setHeld.ts'
import type { EngineVsm } from '../../../../modules/shadows/engine.ts'
import { destroyMask } from './vsmMask.ts'
import { engineVsmBytes } from './vsmStats.ts'
import { engineVsmSideBytes } from '../bytes/passStateBytes.ts'

function destroyEngineVsm(vsm: EngineVsm) {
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

/** The set `vsm` — its pool, tables, mask and readbacks — retired on `device` (`retireOrDestroy`):
 *  an image encoded and not yet submitted may still bind it, so it is destroyed after that image's
 *  submit; with no device, at once. Whoever held it forgets it. Its bytes — the set's
 *  (`engineVsmBytes`) and its buffers beside it (`engineVsmSideBytes`) — are given back to the
 *  budget's admissions at once (`GpuDeviceLedger.retiring`): a set made in its place this image is
 *  admitted as the state its submit leaves. */
export function retireEngineVsm(device: GPUDevice | undefined, vsm: EngineVsm) {
  retireOrDestroy(device, {
    get retiredBytes() {
      return engineVsmBytes(vsm) + (device ? engineVsmSideBytes(device.limits) : 0)
    },
    destroy: () => destroyEngineVsm(vsm),
  })
}

/** Lets go of the maps `rt`'s lights hold (`retireEngineVsm`) and forgets them: the next frame that
 *  shadows makes them anew, their cache restarted. */
export function releaseEngineVsm(rt: Pick<WebgpuPagesRuntime, 'lights' | 'gpu'>) {
  const { lights } = rt,
    { vsm } = lights
  lights.vsm = undefined
  if (vsm) retireEngineVsm(rt.gpu.device, vsm)
}
