// What the sky's code does over a session's life beside its frames: the word the session was given
// of its sky taken in at each frame's entry, so a code that arrived after the word draws it from
// then on (`followGivenSky`), and all the session holds of the sky given back at the module's stop
// (`releaseSky`).
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { skyLightStateOf } from '../../frame/render/skyLightState.ts'
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import { skyGiven } from './given.ts'
import { landDueSky } from './landing.ts'
import { skyRuns } from './world/gate.ts'
import { disposeCloudView } from './clouds/viewTargets.ts'
import { applySkyToRuntime, disposeSkyModule, skyStateOf } from './frame/encodeCloudsSky.ts'
import { releaseSkyMeshes } from './frame/encodeSkyMeshes.ts'
import { releaseAirlessFrame } from './frame/airlessFrame.ts'
import { releaseSkyLightTraced, skyLightViewOf } from './skyLightTraced/skyLightTracedState.ts'

/**
 * The code's ask at each frame's entry (`PassSlotCode.ask`): the word the session `rt` was last
 * given of its sky (`skyGiven`) taken in — none while the module is off (`skyRuns`) —, as
 * `Engine.applySky` takes it once the code arrived. A word it holds already moves nothing
 * (`applySkyToRuntime`), allocation-free: a code that arrived after the word, the module turned on
 * after the session's first image, takes it at the first entry after its arrival, the session
 * drawing the image of the module off until then, and until every part of the sky is ready — its
 * capture and programs warming meanwhile —, then shows them all in one image (`skyShown`,
 * `followSkyLanding`): the landing an image found due is taken here, at the entry of the next
 * (`landDueSky`).
 */
export function followGivenSky(rt: WebgpuPagesRuntime) {
  const kept = skyGiven(rt)
  if (kept) applySkyToRuntime(rt, skyRuns(rt.context) ? kept.sky : undefined, kept.scene)
  landDueSky(rt)
}

/** Whether the view whose share of the GPU group is `gpu` held clouds or a ray-traced sky light,
 *  given back (`disposeCloudView`; `releaseSkyLightTraced`: its textures, directions, table,
 *  denoiser history and uniforms retired): the module's stop for every view, and the code's
 *  `PassSlotCode.releaseView` — a view parked or let go, as every module's share of it, and the
 *  view's targets released, which the clouds' images and the traced light are sized to. */
export function releaseViewSky(gpu: { viewKey?: object }) {
  // The share a release of every view hands is the view's whole GPU group (`releaseEveryView`).
  const share = gpu as Pick<WebgpuPagesRuntime['gpu'], 'clouds'>
  const held = !!share.clouds || !!skyLightViewOf(gpu)
  disposeCloudView(share)
  releaseSkyLightTraced(gpu)
  return held
}

/**
 * The sky module's stop (`PassSlotCode.release`): all the session `rt` holds of the sky given back —
 * the word followed with its sources, the clouds' material, the sky light's cubes and the backdrop
 * (`disposeSkyModule`: the sky light's capture and the clouds' shadow maps let go with their
 * sources), the sky meshes' capture with its views (`releaseSkyMeshes`), the frame of the clouds'
 * air where the scene has none (`releaseAirlessFrame`), every view's clouds and ray-traced sky
 * light, and
 * the sky light's read uniform, which only a light the code set fills (`writeSkyLightParams`),
 * retired with the image that may still name it: the programs read the stand-in from then on, as
 * before any light. Whether it held any: the image after is then drawn again.
 */
export function releaseSky(rt: WebgpuPagesRuntime) {
  // A word followed holds the sky's sources and what they made; one taken away already gave them back.
  let held = !!skyStateOf(rt)?.given
  disposeSkyModule(rt)
  held = releaseSkyMeshes(rt) || held
  releaseAirlessFrame(rt)
  held = releaseEveryView(rt, releaseViewSky) || held
  const light = skyLightStateOf(rt)
  const params = light.params
  light.params = light.read = undefined
  retireOrDestroy(rt.gpu.device, params)
  return held || !!params
}
