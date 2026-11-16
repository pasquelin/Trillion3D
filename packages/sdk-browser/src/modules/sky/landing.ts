// The sky's landing after a session's first image (`./shown.ts`): the code's own reading of whether
// every part of the sky the session was given is ready to show — the sky light's capture holding a
// whole cube, the view's cloud programs, the clouds' shadow maps' run, the backdrop's program and
// the air's variants —, and the landing, told once, taken at the next frame's entry, that shows them
// all in its image.
import { skyLightGetsCube } from '../../../../sdk-core/src/modules/sky/skyLight.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { skyLightReady, skyLightStateOf } from '../../frame/render/skyLightState.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { cloudShadowsSettled } from './clouds/encodeShadowMaps.ts'
import { skyStateOf, type SkyAirWanted } from './frame/encodeCloudsSky.ts'
import { skyBackdropSettled } from './frame/skyBackdrop.ts'
import { landSky } from './shown.ts'

/** Whether the sky light holds the landing back no more: none given, one that never gets a cube
 *  (`skyLightGetsCube`: a specified cubemap given none and no backdrop's picture), its capture
 *  holding a whole cube (`skyLightReady`), or a program of it refused (`SkyLightCapture.refused`,
 *  named once by the capture's failure): the sky shows without the light until its retry lands. */
function captureSettled(rt: WebgpuPagesRuntime) {
  const state = skyLightStateOf(rt),
    { source } = state
  if (!source || !skyLightGetsCube(source.part, !!source.backdrop) || skyLightReady(state)) return true
  return state.capture?.refused === true
}

/** Whether the air's variants the sky wants (`SkyState.air`: the haze apart, the haze around the
 *  capture's place) hold the landing back no more: none wanted, no atmosphere's work, or each one's
 *  compile ended — started off the frame while the sky is hidden (`requestSkyAir`), read here
 *  without asking; one refused lets the sky show, its image without it until its retry lands. */
function airSettled(rt: WebgpuPagesRuntime, air: SkyAirWanted) {
  const { atmosphere } = rt.gpu
  if (!atmosphere) return true
  return (
    (!air.separate || variantEnded(atmosphere.variant('hazeSeparate'))) &&
    (!air.capture360 || variantEnded(atmosphere.variant('capture360')))
  )
}

/** Whether a variant's compile ended: compiled, or refused. */
const variantEnded = (variant: { readonly ready: boolean; readonly refused: boolean }) =>
  variant.ready || variant.refused

/** Whether the image of the session `rt`, its sky not shown (`skyShown`), reads the sky's parts
 *  for its landing: the main view's, a word followed, no landing due yet. What the view's clouds
 *  read before their own reading of their programs (`cloudsReady`): an image that reads none does
 *  no more. Allocation-free. */
export function skyAwaitsLanding(rt: WebgpuPagesRuntime) {
  const state = skyStateOf(rt)
  return rt.views.active === rt.views.main && !!state?.sky && !state.landingDue
}

/**
 * The sky of the session `rt`, which awaits its landing (`skyAwaitsLanding`), due to land where
 * every part of it is ready: the view's cloud programs compiled (`clouds`, the view's clouds' own
 * reading, `encodeClouds`), the sky light's capture holding a whole cube, the clouds' shadow maps'
 * run, the backdrop's program and the air's variants the sky wants landed. The landing is not taken
 * mid-image, which would show the sky to the passes after this one and not to those before: it is
 * marked due (`SkyState.landingDue`), and the next frame's entry takes it (`landDueSky`). Each
 * part's own landing draws the view again meanwhile, so the image that finds the last one ready
 * comes. Allocation-free.
 */
export function followSkyLanding(rt: WebgpuPagesRuntime, clouds: boolean) {
  const state = skyStateOf(rt)
  if (!state || !clouds || !captureSettled(rt) || !cloudShadowsSettled(rt)) return
  if (skyBackdropSettled(rt) && airSettled(rt, state.air)) state.landingDue = true
}

/** The landing marked due by an image before (`followSkyLanding`), taken at this frame's entry
 *  (`followGivenSky`, the code's ask), before any pass of its image reads the sky: the image shows
 *  every part from its first pass to its last. The sky light the probes held none of is a change of
 *  the light they hold: the sky's epoch rises, and the bounce begins its light again
 *  (`restartOnLightChange`), as a cube landed does. Told once, as a word of the sky module is
 *  (`skyModule`): the image is drawn, still or not. Nothing while none is due; a word taken away
 *  meanwhile took the mark with it (`dropSky`). */
export function landDueSky(rt: WebgpuPagesRuntime) {
  const state = skyStateOf(rt)
  if (!state?.landingDue) return
  state.landingDue = false
  landSky(rt)
  rt.bounce.skyEpoch++
  rt.run.gate.resourcesChanged(CAUSE.skyModule)
}
