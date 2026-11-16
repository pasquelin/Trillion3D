// THE HAIR STRANDS' CODE, the `hair` family (`session/host/families.ts`): their passes, encoded at
// the pass slots' points where the renderer called them before they moved — their tangents, macro
// groups, bounds and visibility once the tone table is baked (`afterToneTable`), their light once
// the sky lit by rays is added (`afterSkyTraced`), laid on the image before the translucent layers
// or after them as `hairStrandsComposition` says (`beforeLayers`, `afterLayers`), their debug views
// over the composed image (`overImage`) —, the temporal pass's patch of their velocity asked for
// the image that may draw them, a quiet view drawn again while one of those views shows them, and
// what the module's stop, a session's close and a view parked or let go give back, as the pass
// slots call them once the family arrived (`frame/slots/run.ts`); and, lent to the shadow maps'
// projection as it loads (`lendHairSurfaceShadow`), their shadow over the surfaces. What the frame
// reads of the strands while this is absent — their row and its rule, the read sides of the passes
// that bind a drawn view — is their doors' (`./engine.ts`, `./view/engine.ts`,
// `./visibility/engine.ts`, `./debugLines/engine.ts`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { askStrandsVelocity } from '../../post/taa/velocityFrame.ts'
import { encodeHairDebug, hairDebugShown } from './debugView.ts'
import { encodeHairStrands, releaseHairView, stopHairStrands } from './frame.ts'
import { composeHairStrands, encodeHairLighting } from './lighting.ts'
import { encodeHairSurfaceShadow } from './surfaceShadowPass.ts'
import { lendHairSurfaceShadow } from './surfaceShadowLent.ts'
import { hairWanted } from './wanted.ts'

export const passSlot: PassSlotCode = {
  encode(rt, point, { device, encoder, cam }) {
    if (point === 'afterToneTable') encodeHairStrands(rt, device, encoder, cam)
    // While the image may draw none, the visibility gave all back: nothing else of the strands.
    else if (!hairWanted(rt)) return
    else if (point === 'afterSkyTraced') encodeHairLighting(rt, device, encoder, cam)
    else if (point === 'beforeLayers') composeHairStrands(rt, device, encoder, 'beforeTranslucent')
    else if (point === 'afterLayers') composeHairStrands(rt, device, encoder, 'afterTranslucent')
    else encodeHairDebug(rt, device, encoder, cam)
  },
  // The temporal pass's patch of the strands' velocity, where the image may draw them: the stage
  // compiles it for no other page.
  ask(rt, device) {
    if (hairWanted(rt)) askStrandsVelocity(rt, device)
  },
  drawsAgain: hairDebugShown,
  release: stopHairStrands,
  releaseView: releaseHairView,
}

lendHairSurfaceShadow(encodeHairSurfaceShadow)
