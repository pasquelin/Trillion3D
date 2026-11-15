// THE DECALS' CODE, the `decals` family (`session/host/families.ts`): the scene's decals laid over
// the surfaces the opaque resolve wrote, at the `writtenSurfaces` point, and their emissions added
// to the lit surfaces, at the `overLitImage` point; the programs of every decal of the scene asked
// at each frame's entry; whether a quiet view is drawn again for them; and all a session holds of
// them given back at the module's stop — as the pass slots call them once the family arrived
// (`frame/slots/run.ts`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import {
  askDecalPrograms,
  decalsWaiting,
  encodeDecalEmission,
  encodeDecals,
  releaseDecals,
} from './decalFrame.ts'

export const passSlot: PassSlotCode = {
  encode(rt, point, { device, encoder, cam }) {
    rt.run.gpuDrawCalls +=
      point === 'writtenSurfaces'
        ? encodeDecals(rt, device, encoder, cam)
        : encodeDecalEmission(rt, device, encoder)
  },
  ask: askDecalPrograms,
  drawsAgain: decalsWaiting,
  release: releaseDecals,
}
