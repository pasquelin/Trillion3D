import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { bounceAsked } from '../backend/state/bounce.ts'
import { keepsBeautyChain, showsRaw } from '../../visibility/shader/shadeMode.ts'
import { skyLightGetsCube, skyLightShines } from '../../../../sdk-core/src/modules/sky/engine.ts'
import { heldSkyLight } from '../render/skyLightHeld.ts'
import { readSimpleLightSetting } from '../../../../sdk-core/src/contracts/simpleLightOptions.ts'

/**
 * True when the image must be lit by the declared lights. False in the only unlit view: `unlit`
 * requested by the host, or `auto` on a scene with no light — there, raw albedo comes out as-is.
 *
 * The light count does not enter the decision. An explicitly requested `lit` view lights even with
 * no light: the contract then outputs black, emissives kept, and that is the right answer — a scene
 * no source lights is black. Falling back to albedo made a room bright when the host had just turned
 * off all its lights, with no blackout showing.
 */
export function wantsContractLighting(rt: WebgpuPagesRuntime) {
  return !rt.lights.store.unlit
}

/** Whether the active view draws light: the contract's lighting, and the view's own switch. */
export const litView = (rt: WebgpuPagesRuntime) =>
  wantsContractLighting(rt) && rt.views.active.overrides.lighting

/** Whether the image shows the lit image as the lighting draws it — a lit view that paints no raw
 *  values (`showsRaw`) —: what the air and the fog are laid over; the unlit view and the views that
 *  paint raw values show neither. */
export const litImageShown = (rt: WebgpuPagesRuntime) =>
  wantsContractLighting(rt) && !showsRaw(rt.run.diagnostic)

/** Whether the lights shine (`directLights`): off, the image counts none of them (`lampCount`) and the
 *  light buffer holds none (`WebgpuLightState.lampsOn`). */
export const lampsShine = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readSimpleLightSetting(rt, 'directLights')

/** The lamps the world declares, the simple ones counted: a scene with only those is lit and builds its lists. None
 *  while the lights are off (`lampsShine`): no list, no shadow's plan, no pass of a light. */
export const lampCount = (rt: Pick<WebgpuPagesRuntime, 'lights' | 'context'>) =>
  lampsShine(rt) ? rt.lights.store.count + rt.lights.store.simple.count : 0

/** Whether this image works the lamps: their lists and their shadows' plan, in a view that draws light. */
export const litByLamps = (rt: WebgpuPagesRuntime) => lampCount(rt) > 0 && litView(rt)

/** A view that captures the scene lighting it, the world holding no lamp: no global illumination there: its cube would hold its own bounce, and its black sky would be traced into the probes. */
const lamplessCapture = (rt: WebgpuPagesRuntime) =>
  rt.views.active.overrides.cubeCapture && lampCount(rt) === 0

/** Whether a sky light lights this view: it gives light, will have a cube to read — a specified cubemap given none makes it of the
 *  backdrop's picture its source is handed (`SkyLightSource.backdrop`) —, and the view reads it. */
const skyLightLights = (rt: WebgpuPagesRuntime) => {
  const part = heldSkyLight(rt)
  return (
    !!part &&
    rt.views.active.overrides.skyLighting &&
    skyLightShines(part) &&
    skyLightGetsCube(part, !!rt.skyLight?.source?.backdrop)
  )
}

/** Whether this image has what the bounce lights it with: a lamp, a sky light that lights it or a
 *  surface that gives light (`ShadeCensus.lights`), or the probes one of them rigged, which stay.
 *  With none of them no probe is rigged, and no pixel would read one; nor where the rig was refused
 *  (`reason`): for good where the device refused it, until a later round of the code arrives where
 *  its round was refused (`askBounce`). */
export const bounceHasLight = (rt: WebgpuPagesRuntime) =>
  !rt.bounce.reason &&
  !lamplessCapture(rt) &&
  (!!rt.bounce.probes || lampCount(rt) > 0 || skyLightLights(rt) || !!rt.vis.shadeCensus?.lights)

/** Whether the probes the host wants are still to rig, in a view that draws light and has what they light it with: the bounce asked while its
 *  module runs (`bounceAsked`), its code's readiness aside, so a module started after the first image rigs them while its images draw the
 *  bounce off's (`WebgpuBounceState.waking`). */
export const bounceRigOwed = (rt: WebgpuPagesRuntime) =>
  bounceAsked(rt) && !rt.bounce.probes && litView(rt) && bounceHasLight(rt)

/** The probes this image works, and the lighting reads: those rigged (`bounceHasLight`), the bounce on, in a view that draws light. Probes read and not
 *  worked hold a light that was. */
export const litProbes = (rt: WebgpuPagesRuntime) =>
  litView(rt) && rt.bounce.wanted && !lamplessCapture(rt) ? rt.bounce.probes : undefined

/** Whether this image is the beauty one, its whole chain kept: the diagnostic view off, or a view
 *  of the lit image that keeps it (`keepsBeautyChain`), and no second-camera capture. */
export const beautyImage = (rt: Pick<WebgpuPagesRuntime, 'run' | 'capture'>) =>
  keepsBeautyChain(rt.run.diagnostic) && !rt.capture.capturing
