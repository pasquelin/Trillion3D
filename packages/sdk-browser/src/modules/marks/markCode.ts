// THE TYRE MARKS' CODE, the `marks` family (`session/host/families.ts`): the world's marks laid over
// the surfaces the opaque resolve wrote, after the decals, at the `writtenSurfaces` point; their
// program asked at each frame's entry; whether a quiet view is drawn again while one fades; and all
// a session holds of them given back at the module's stop or the session's close — the world's ring
// the world's, which the module's stop alone lets go — as the pass slots call them once the family
// arrived (`frame/slots/run.ts`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { askMarkProgram, encodeMarks, marksFading, releaseMarkPass } from './markFrame.ts'

export const passSlot: PassSlotCode = {
  encode(rt, _point, { device, encoder, cam }) {
    rt.run.gpuDrawCalls += encodeMarks(rt, device, encoder, cam)
  },
  ask: askMarkProgram,
  drawsAgain: marksFading,
  release: releaseMarkPass,
}
