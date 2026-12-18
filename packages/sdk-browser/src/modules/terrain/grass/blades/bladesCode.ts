// THE GRASS BLADES' CODE, the `grassBlades` family (`session/host/families.ts`): the world's
// varieties of blades sown and drawn into the surfaces the opaque resolve wrote, at the
// `writtenSurfaces` point, before the decals (`./bladesFrame.ts`), and cast into the pages the
// shadow maps cleared at the `shadowPagesCleared` point (`./shadowFrame.ts`); their programs asked at each
// frame's entry; a quiet view drawn again, and its image judged moving by itself, while the wind or
// a push moves them on the world's clock;
// and all a session or a view holds of them given back — as the pass slots call them once the
// family arrived (`frame/slots/run.ts`).
import type { PassSlotCode } from '../../../../frame/slots/passSlot.ts'
import { askGrassVelocity } from '../../../../post/taa/velocityFrame.ts'
import { askBladeDrawPrograms } from './bladePass.ts'
import {
  bladesMoveBySelf,
  bladesMoving,
  bladesSealPyramid,
  bladesWantTufts,
  encodeBlades,
  releaseBladesOfSession,
  releaseBladesOfView,
} from './bladesFrame.ts'
import { askBladeSeedPrograms } from './seedPass.ts'
import { encodeBladeShadowsAt } from './shadowFrame.ts'
import { askBladeShadowPrograms } from './shadowPass.ts'

export const passSlot: PassSlotCode = {
  encode(rt, point, { device, encoder, cam, shadowPages }) {
    // Their shadows, as the image sowed them, into the pages the shadow maps cleared.
    if (point === 'shadowPagesCleared') {
      if (shadowPages) encodeBladeShadowsAt(rt, device, encoder, shadowPages)
      return
    }
    rt.run.gpuDrawCalls += encodeBlades(rt, device, encoder, cam)
  },
  ask(rt, device) {
    askBladeSeedPrograms(device)
    askBladeDrawPrograms(device, bladesWantTufts(rt))
    askBladeShadowPrograms(device)
    // The velocity stage's patch of their own vectors, where a pass reads the vectors.
    askGrassVelocity(rt, device)
  },
  drawsAgain: bladesMoving,
  sealsPyramid: bladesSealPyramid,
  movesBySelf: bladesMoveBySelf,
  release: releaseBladesOfSession,
  releaseView: releaseBladesOfView,
}
