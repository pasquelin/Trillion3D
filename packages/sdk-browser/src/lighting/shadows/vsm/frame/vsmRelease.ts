// The engine's maps let go (`EngineVsm`, `engineVsm.ts`): every part of their set given back
// (`../setHeld.ts`), with their mask, their mask denoise (`../denoise/denoiseHeld.ts`) and readbacks —
// what the session's close and the plan call, whatever the maps draw. No pass.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { ledgerRetiring } from '../../../../gpu/core/deviceLedger.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import {
  releaseVsmHairProjection,
  releaseVsmInvalidation,
  releaseVsmOcclusion,
  releaseVsmPageManagement,
  releaseVsmProjection,
  releaseVsmRender,
  releaseVsmThrottle,
} from '../setHeld.ts'
import { releaseVsmDenoise } from '../denoise/denoiseHeld.ts'
import type { EngineVsm } from '../../../../modules/shadows/engine.ts'
import { destroyMask } from './vsmMask.ts'
import { engineVsmBytes } from './vsmStats.ts'

/**
 * Gives back everything the set holds — its maps and tables, its passes' state, its mask, its mask
 * denoise, its ids and readbacks —, retired whole on its device (`retire`): the frame under way, or
 * one that holds its submit for its slot (`OwedImage.part`), may still name any of them; they are
 * destroyed together once no encoder open at the release is left. Its bytes count as room on the
 * budget from the release (`ledgerRetiring`): what replaces it — a set, its mask, the frame's lists —
 * is admitted as if they were gone, and the credit leaves as they do. A session's close, the shadows
 * module's stop, a set made again larger (`regrowEngineVsm`) or refused by the device's late verdict
 * (`madeSet`), and a quality that lets the set go (`shadowDynamicDeallocationMode`) give it back so.
 */
export function destroyEngineVsm(vsm: EngineVsm) {
  const credit = ledgerRetiring(vsm.device, engineVsmBytes(vsm))
  retire(vsm.device, { destroy: () => destroySet(vsm, credit) })
}

/** What `vsm` holds, destroyed, and its budget's `credit` taken back: run by its retirement
 *  (`destroyEngineVsm`) alone. */
function destroySet(vsm: EngineVsm, credit: (() => void) | undefined) {
  credit?.()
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
  releaseVsmDenoise(vsm)
  vsm.statsReadback.destroy()
  vsm.accumulate.destroy()
}

/** Frees the maps `lights` hold and forgets them: the next frame that shadows makes them anew,
 *  their cache restarted. */
export function releaseEngineVsm(lights: WebgpuPagesRuntime['lights']) {
  if (lights.vsm) destroyEngineVsm(lights.vsm)
  lights.vsm = undefined
}
