// THE AMBIENT OCCLUSION'S CODE, the `ambientOcclusion` family (`session/host/families.ts`): the
// programs its next image binds, asked at each frame's entry and the preparation's end, its passes,
// encoded at the `occlusion` point, the texture they leave the lighting, its metrics, whether its
// history still settles, and what the module's stop, or a view parked or let go, gives back — as
// the pass slots call them once the family arrived (`frame/slots/run.ts`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import {
  ambientOcclusionMetrics,
  ambientOcclusionSettling,
  askAmbientOcclusion,
  encodeAmbientOcclusion,
  occlusions,
  releaseOcclusionView,
} from './frame.ts'
import { releaseOcclusion } from './release.ts'

export const passSlot: PassSlotCode = {
  ask: askAmbientOcclusion,
  encode: (rt, _point, frame) => encodeAmbientOcclusion(rt, frame.encoder, frame.cam),
  resources(rt, into, lit) {
    into.ambientOcclusion = lit ? occlusions.get(rt.gpu)?.output : undefined
  },
  metrics: (rt) => ambientOcclusionMetrics(occlusions.get(rt.gpu)),
  settling: ambientOcclusionSettling,
  release: releaseOcclusion,
  releaseView: releaseOcclusionView,
}
