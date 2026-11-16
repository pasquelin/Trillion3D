/**
 * THE SAMPLED LIGHTING'S STOP (`PassSlotCode.release`): what it holds of a session given back, every
 * view's — so a start makes all again as if made then, and nothing of before the stop is read after
 * it. Also the session's close, once its views let theirs go (`releaseSlotsHeld`).
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView, type WebgpuView } from '../../frame/backend/state/view.ts'
import { disposeSampledDebug } from './debug/frame.ts'
import { disposeSampledLights, forgetSampledInputs } from './frame.ts'
import { disposeSampledHair, forgetSampledHair } from './hairFrame.ts'
import { forgetSampled } from './sampledOutputs.ts'
import { disposeSampledVolumes, forgetVolumeFrame } from './volumeFrame.ts'

/** The light the sampled lighting left the nearest translucent layer of the view of `gpu` given back
 *  (`FrontLayer.releaseLit`), retired with the image that may still name it: the layer is the
 *  view's reflection's, no record of the sampled lighting's. Whether it held it. */
function releaseFrontLit(gpu: { viewKey?: object }) {
  const share = gpu as WebgpuView['gpu']
  return !!share.reflection?.front.releaseLit(share)
}

/**
 * The sampled lights module stopped: all the session `rt` holds of the sampled lighting given back:
 * the light it left the nearest translucent layer of each of its views, the drawn one, the main one
 * and those drawn beside it (`releaseEveryView`); the debug views; the records its images wrote,
 * which name the last image's resources (`forgetSampledInputs`, `forgetVolumeFrame`,
 * `forgetSampledHair`); and, on the session's device,
 * every view's record (the lights' power and ranks, both layers' histories and targets, the
 * volumes), the kits, the volumes' programs and the hair strands' draws (`disposeSampledLights`).
 * Each buffer and texture an image being encoded may still name is retired; what it left the other
 * owners is forgotten (`forgetSampled`), so the next image's key walks the lights; with the records
 * gone, the next resolve of the lit resources fills no light it left (its row's `fills`), so no
 * image binds a texture it gave back. Whether it held any: the image after is then drawn again.
 */
export function releaseSampledLights(rt: WebgpuPagesRuntime) {
  let held = forgetSampled(rt)
  held = releaseEveryView(rt, releaseFrontLit) || held
  held = disposeSampledDebug(rt) || held
  held = forgetSampledInputs(rt) || held
  held = forgetVolumeFrame(rt) || held
  held = forgetSampledHair(rt) || held
  const { device } = rt.gpu
  if (!device) return held
  held = disposeSampledLights(device) || held
  held = disposeSampledVolumes(device) || held
  return disposeSampledHair(device) || held
}
