// THE DENSITY VOLUMES' CODE, the `volumes` family (`session/host/families.ts`): their passes —
// the shadows they cast, built before the lights are applied, and the volumes laid over the lit
// image, under the transparents or over them as their composition says —, their programs, tables and
// per-view state, as the pass slots call them once the family arrived (`frame/slots/run.ts`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { encodeDensityVolumes } from './liveShadingFrame.ts'
import {
  densityVolumesPlaying,
  releaseSessionVolumes,
  releaseViewVolumes,
} from './liveShadingState.ts'
import { volumesUnderTransparents } from './wanted.ts'

export const passSlot: PassSlotCode = {
  /** The shadows the volumes cast at `preLight`, before any light is applied; the volumes over the
   *  lit image at the one of `underTransparents` and `overTransparents` their composition names. */
  encode(rt, point, { device, encoder, cam }) {
    if (point === 'preLight') encodeDensityVolumes(rt, device, encoder, cam, 'shadows')
    else if ((point === 'underTransparents') === volumesUnderTransparents(rt))
      encodeDensityVolumes(rt, device, encoder, cam)
  },
  drawsAgain: densityVolumesPlaying,
  release: releaseSessionVolumes,
  releaseView: releaseViewVolumes,
}
