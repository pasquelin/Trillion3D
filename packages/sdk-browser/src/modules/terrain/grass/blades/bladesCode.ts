// THE GRASS BLADES' CODE, the `grassBlades` family (`session/host/families.ts`): the world's
// varieties of blades sown and drawn into the surfaces the opaque resolve wrote, at the
// `writtenSurfaces` point, before the decals (`./bladesFrame.ts`); their programs asked at each
// frame's entry; a quiet view drawn again, and its image judged moving by itself, while the wind or
// a push moves them on the world's clock;
// and all a session or a view holds of them given back — as the pass slots call them once the
// family arrived (`frame/slots/run.ts`).
import type { PassSlotCode } from '../../../../frame/slots/passSlot.ts'
import { releaseEveryView } from '../../../../frame/backend/state/view.ts'
import { askGrassVelocity } from '../../../../post/taa/velocityFrame.ts'
import { releaseBladeListsView } from './bladeLists.ts'
import { askBladeDrawPrograms } from './bladePass.ts'
import { bladesMoving, encodeBlades, releaseBladesView } from './bladesFrame.ts'
import { releaseGroundClipmapView } from './groundClipmap.ts'
import { releasePushFieldView } from './pushers.ts'
import { releaseUndersideView } from './underside.ts'
import { askBladeSeedPrograms } from './seedPass.ts'

/** Everything the view of `gpu` holds of the blades given back: its draws, its lists, its
 *  clipmaps, its objects' undersides and its push field. Whether it held any. */
function releaseView(gpu: { viewKey?: object }) {
  let held = releaseBladesView(gpu)
  held = releaseBladeListsView(gpu) || held
  held = releaseGroundClipmapView(gpu) || held
  held = releaseUndersideView(gpu) || held
  return releasePushFieldView(gpu) || held
}

export const passSlot: PassSlotCode = {
  encode(rt, _point, { device, encoder, cam }) {
    rt.run.gpuDrawCalls += encodeBlades(rt, device, encoder, cam)
  },
  ask(rt, device) {
    askBladeSeedPrograms(device)
    askBladeDrawPrograms(device)
    // The velocity stage's patch of their own vectors, where a pass reads the vectors.
    askGrassVelocity(rt, device)
  },
  drawsAgain: bladesMoving,
  movesBySelf: bladesMoving,
  release: (rt) => releaseEveryView(rt, releaseView),
  releaseView,
}
