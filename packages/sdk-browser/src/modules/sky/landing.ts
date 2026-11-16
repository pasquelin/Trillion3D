// The sky's landing after a session's first image (`./shown.ts`): the code's own reading of whether
// every part of the sky the session was given is ready to show — the sky light's capture holding a
// whole cube, the view's cloud programs, the clouds' shadow maps' run and the backdrop's program —,
// and the landing, told once, that shows them all in the next image.
import { skyLightGetsCube } from '../../../../sdk-core/src/modules/sky/skyLight.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { skyLightReady, skyLightStateOf } from '../../frame/render/skyLightState.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { cloudShadowsSettled } from './clouds/encodeShadowMaps.ts'
import { skyStateOf, type SkyAirWanted } from './frame/encodeCloudsSky.ts'
import { skyBackdropSettled } from './frame/skyBackdrop.ts'
import { landSky, skyShown } from './shown.ts'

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

/**
 * The sky of the session `rt` landed where it is not shown yet (`skyShown`) and every part of it is
 * ready, read on the main view's image: the view's cloud programs compiled (`clouds`, the view's
 * clouds' own reading, `encodeClouds`), the sky light's capture holding a whole cube, the clouds'
 * shadow maps' run, the backdrop's program and the air's variants the sky wants landed. The landing tells the view once, as a word of
 * the sky module does (`skyModule`): the next image, still or not, shows every part together. Each part's own
 * landing draws the view again meanwhile, so the image that finds the last one ready comes. None
 * while no word is followed. Allocation-free.
 */
export function followSkyLanding(rt: WebgpuPagesRuntime, clouds: boolean) {
  const state = skyStateOf(rt)
  if (skyShown(rt) || rt.views.active !== rt.views.main || !state?.sky) return
  if (!clouds || !captureSettled(rt) || !cloudShadowsSettled(rt) || !skyBackdropSettled(rt)) return
  if (!airSettled(rt, state.air)) return
  landSky(rt)
  rt.run.gate.resourcesChanged(CAUSE.skyModule)
}
