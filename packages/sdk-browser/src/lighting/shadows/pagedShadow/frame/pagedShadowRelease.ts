// The engine's maps let go (`EnginePagedShadow`, `enginePagedShadow.ts`): every part of their set given back
// (`../setHeld.ts`), with their mask, their mask denoise (`../denoise/denoiseHeld.ts`) and readbacks —
// what the session's close and the plan call, whatever the maps draw. No pass.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { retireOrDestroy } from '../../../../gpu/core/frameRetire.ts'
import {
  releasePagedShadowHairProjection,
  releasePagedShadowInvalidation,
  releasePagedShadowOcclusion,
  releasePagedShadowPageManagement,
  releasePagedShadowProjection,
  releasePagedShadowRender,
  releasePagedShadowThrottle,
} from '../setHeld.ts'
import { releasePagedShadowDenoise } from '../denoise/denoiseHeld.ts'
import type { EnginePagedShadow } from '../../../../modules/shadows/engine.ts'
import { destroyMask } from './pagedShadowMask.ts'
import { enginePagedShadowBytes } from './pagedShadowStats.ts'
import { enginePagedShadowSideBytes } from '../bytes/passStateBytes.ts'

/** Everything the set holds — its maps and tables, its passes' state, its mask, its mask denoise,
 *  its ids and readbacks — destroyed: run by its retirement (`retireEnginePagedShadow`) alone. */
function destroyEnginePagedShadow(pagedShadow: EnginePagedShadow) {
  pagedShadow.marking.destroy()
  pagedShadow.feedback.destroy()
  releasePagedShadowRender(pagedShadow.res)
  releasePagedShadowPageManagement(pagedShadow.res)
  releasePagedShadowOcclusion(pagedShadow.res)
  releasePagedShadowInvalidation(pagedShadow.res)
  releasePagedShadowProjection(pagedShadow.res)
  releasePagedShadowHairProjection(pagedShadow.res)
  releasePagedShadowThrottle(pagedShadow.res)
  pagedShadow.res.destroy()
  pagedShadow.lightIds.destroy()
  pagedShadow.directionalIds.destroy()
  destroyMask(pagedShadow.mask)
  releasePagedShadowDenoise(pagedShadow)
  pagedShadow.statsReadback.destroy()
  pagedShadow.accumulate.destroy()
}

/** The set `pagedShadow` — its pool, tables, mask and readbacks — retired on `device` (`retireOrDestroy`):
 *  an image encoded and not yet submitted may still bind it, so it is destroyed after that image's
 *  submit; with no device, at once. Whoever held it forgets it. Its bytes — the set's
 *  (`enginePagedShadowBytes`) and its buffers beside it (`enginePagedShadowSideBytes`) — are given back to the
 *  budget's admissions at once (`GpuDeviceLedger.retiring`): a set made in its place this image is
 *  admitted as the state its submit leaves. */
export function retireEnginePagedShadow(
  device: GPUDevice | undefined,
  pagedShadow: EnginePagedShadow,
) {
  retireOrDestroy(device, {
    get retiredBytes() {
      return (
        enginePagedShadowBytes(pagedShadow) +
        (device ? enginePagedShadowSideBytes(device.limits) : 0)
      )
    },
    destroy: () => destroyEnginePagedShadow(pagedShadow),
  })
}

/** Lets go of the maps `rt`'s lights hold (`retireEnginePagedShadow`) and forgets them: the next frame that
 *  shadows makes them anew, their cache restarted. */
export function releaseEnginePagedShadow(rt: Pick<WebgpuPagesRuntime, 'lights' | 'gpu'>) {
  const { lights } = rt,
    { pagedShadow } = lights
  lights.pagedShadow = undefined
  if (pagedShadow) retireEnginePagedShadow(rt.gpu.device, pagedShadow)
}
