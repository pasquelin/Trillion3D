// THE HETEROGENEOUS VOLUMES' CODE, the `volumes` family (`session/host/families.ts`): their passes —
// the shadows they cast, built before the lights are applied, and the volumes laid over the lit
// image, under the transparents or over them as their composition says —, their programs, tables and
// per-view state, as the pass slots call them once the family arrived (`frame/slots/run.ts`).
import { readHeterogeneousVolumeSetting } from '../../../../sdk-core/src/contracts/heterogeneousVolumeOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { encodeHeterogeneousVolumes } from './liveShadingFrame.ts'
import {
  heterogeneousVolumesPlaying,
  releaseSessionVolumes,
  releaseViewVolumes,
} from './liveShadingState.ts'

/** Whether the volumes are laid under the transparents. Composited with the translucency
 *  (`Translucency` on), the volumes go before the transparents, which are then drawn over them, or
 *  after them as `Composition` says; else after (`GetHeterogeneousVolumesComposition`,
 *  `HeterogeneousVolumes.cpp:403`). */
const underTransparents = (rt: WebgpuPagesRuntime) =>
  !!readHeterogeneousVolumeSetting(rt, 'heterogeneousVolumesTranslucency') &&
  readHeterogeneousVolumeSetting(rt, 'heterogeneousVolumesComposition') === 0

export const passSlot: PassSlotCode = {
  /** The shadows the volumes cast at `preLight`, before any light is applied; the volumes over the
   *  lit image at the one of `underTransparents` and `overTransparents` their composition names. */
  encode(rt, point, { device, encoder, cam }) {
    if (point === 'preLight') encodeHeterogeneousVolumes(rt, device, encoder, cam, 'shadows')
    else if ((point === 'underTransparents') === underTransparents(rt))
      encodeHeterogeneousVolumes(rt, device, encoder, cam)
  },
  drawsAgain: heterogeneousVolumesPlaying,
  release: releaseSessionVolumes,
  releaseView: releaseViewVolumes,
}
