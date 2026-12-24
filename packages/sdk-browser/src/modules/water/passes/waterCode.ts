// THE THIN WATER'S CODE, the `water` family (`session/host/families.ts`): its passes,
// encoded at the pass slots' points — its depth among the layers the sun's page marking reads
// (`markedLayers`), then its copies, tiles, shading, sun and composite within the transparents,
// before the layers drawn over it (`inTransparents`) —, the draws they encode counted with the
// transparents', the surface they shaded handed to what the image held back for it on the pass
// frame (`PassFrame.water`), and their own programs asked for the image that binds them, as the
// pass slots call them once the family arrived (`frame/slots/run.ts`), and what they hold given
// back at the module's stop. What
// the frame reads of the water while this is absent — its row, its predicates, the blend program's
// water stage — is its door's (`../engine.ts`).
import type { PassSlotCode } from '../../../frame/slots/passSlot.ts'
import { heldDirectLightResources, pickKeyOf } from '../../../frame/prepare/contractLight.ts'
import { countBlendDraws, litBlendPipelines } from '../../../blend/draw.ts'
import { encodeWater, encodeWaterDepth } from './waterPass.ts'
import { drawsWater, startWaterWaved } from './waterFrame.ts'
import { settleDepthCopy } from './waterSceneGroups.ts'
import { askWaterVelocity } from '../../../post/taa/velocityFrame.ts'
import { waterProgramsLanded } from './waterProgramSet.ts'
import { waterTargetsOf, waterWanted } from '../waterTargets.ts'
import { releaseWater } from './waterRelease.ts'
import { ripplesFrontGroup, ripplesMoving, settleRipples } from '../ripples/ripples.ts'
import { lendWaterRipples } from '../ripples/ripplesLent.ts'
import { lendWaterCaustics } from '../caustics/causticsLent.ts'
import {
  encodeCaustics,
  imageCaustics,
  planImageCaustics,
  settleCaustics,
} from '../caustics/causticsPass.ts'

lendWaterCaustics(planImageCaustics)
lendWaterRipples(ripplesFrontGroup)

export const passSlot: PassSlotCode = {
  encode(rt, point, frame) {
    const { device, encoder } = frame
    if (point === 'litPass') return encodeCaustics(rt, encoder)
    // The lights' key the transparents are lit with, as the frame resolved it just before either
    // point: ahead of the marking (`encodeMarkedLayers`), or bound for the layers (`bindBlend`).
    const key = heldDirectLightResources()
    if (point === 'markedLayers') {
      countBlendDraws(rt, encodeWaterDepth(rt, device, encoder, key))
      return
    }
    const drawn = encodeWater(rt, device, encoder, key)
    countBlendDraws(rt, drawn)
    if (drawn) frame.water = waterTargetsOf(rt, device).views.specular
  },
  drawsAgain: ripplesMoving,
  // Read each image, water in the plan or not: what a setting turned off left held goes here.
  resources(rt, into, lit) {
    settleCaustics(rt)
    settleRipples(rt)
    if (!drawsWater(rt)) settleDepthCopy(rt)
    into.waterCaustics = lit ? imageCaustics(rt) : undefined
  },
  // Where the scene may draw water with the programs that cut it, the water's programs made as one
  // set: asked at the preparation, as the blend program prepared them before they left it — its first
  // image has them made —, started after it, no frame held, the image drawn without the water until
  // they land and the landing drawing the view again once (`waterProgramsLanded`); its subgroup tile
  // list started once they landed, never sharing the compiler with them. The water pipelines of the
  // lit variant the passes bind (`litBlendPipelines`), under the session's own lights' key read pure
  // (`pickKeyOf`, as the layers' asks read it): the shared key the last image left may be another
  // session's, or none yet at the preparation, and would compile a variant this session never draws;
  // a resolve of the passes' resources here would move the state the image's own resolve reads.
  ask(rt, device) {
    if (!rt.vis.blendPipelines?.water || !waterWanted(rt)) return
    askWaterVelocity(rt, device)
    const water = litBlendPipelines(rt, device, pickKeyOf(rt)).water
    if (water && waterProgramsLanded(device, water, rt.run.gate)) startWaterWaved(rt, device)
  },
  // The module stopped, or the session closing: all the passes hold of the session given back
  // (`releaseWater`). What a view keeps of its own goes with it: the field shadow's mask by the
  // cascade, the caustics by their own state (`viewState`).
  release: releaseWater,
}
