/**
 * THE SAMPLED LIGHTING'S STOP (`PassSlotCode.release`): what it holds of a session given back, every
 * view's — so a start makes all again as if made then, and nothing of before the stop is read after
 * it. Also the session's close, once its views let theirs go (`releaseSlotsHeld`).
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView, type WebgpuView } from '../../frame/backend/state/view.ts'
import { heldDirectLightResources } from '../../frame/prepare/contractLight.ts'
import { disposeSampledDebug } from './debug/frame.ts'
import { disposeSampledLights } from './frame.ts'
import { disposeSampledHair } from './hairFrame.ts'
import { releaseSampledLightsView } from './release.ts'
import { forgetSampled } from './sampledOutputs.ts'
import { disposeSampledVolumes } from './volumeFrame.ts'

/** What the sampled lighting holds for the view of `gpu` given back: its record — the lights' power
 *  and ranks, both layers' histories and targets, the volumes — and the light it left the nearest
 *  translucent layer (`FrontLayer.releaseLit`), each retired with the image that may still name it.
 *  Whether it held any. */
function releaseViewHeld(gpu: { viewKey?: object }) {
  const share = gpu as WebgpuView['gpu']
  const lit = !!share.reflection?.front.releaseLit(share)
  return releaseSampledLightsView(gpu) || lit
}

/**
 * The sampled lights module stopped: all the session `rt` holds of the sampled lighting given back —
 * in each of its views, the drawn one, the main one and those drawn beside it (`releaseEveryView`);
 * the debug views; the device's kits, volume programs and the hair strands' draws —, each buffer and
 * texture an image being encoded may still name retired; and what it left the other owners
 * forgotten (`forgetSampled`), so the next image's key walks the lights, and the light it left the
 * lit pass's resources none, the next image binding no texture it gave back. Whether it held any:
 * the image after is then drawn again.
 */
export function releaseSampledLights(rt: WebgpuPagesRuntime) {
  heldDirectLightResources().sampledLight = undefined
  let held = forgetSampled(rt)
  held = releaseEveryView(rt, releaseViewHeld) || held
  held = disposeSampledDebug(rt) || held
  const { device } = rt.gpu
  if (!device) return held
  held = disposeSampledLights(device) || held
  held = disposeSampledVolumes(device) || held
  return disposeSampledHair(device) || held
}
