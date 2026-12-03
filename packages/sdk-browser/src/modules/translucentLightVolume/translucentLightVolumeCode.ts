// THE TRANSLUCENT LIGHT VOLUME'S CODE, the `translucentLightVolume` family
// (`session/host/families.ts`): the volume's own passes, encoded at the pass slots' points where the
// renderer called them before they moved — the volume built over the image's shadow maps once the
// surfaces are lit, before the subsurface scattering (`beforeSky`, first by the table's order), and
// the spheres of its debug view over the lit image once the transparents and the density
// volumes are on it (`overTransparents`, after the volumes' by the table's order) —, its pipelines
// asked at the frame's entry of an image whose surfaces are lit from it, and what the module's stop
// and a session's close give back, as the pass slots call them once the family arrived
// (`frame/slots/run.ts`); lent to the renderer's light step as it loads (`lendVolumeMarks`), the
// cells the surfaces will mark; and, for the blended layers about to join (`./ahead.ts`), their
// stages compiled ahead. What the frame reads of the volume while this is absent — its row, the
// stand-in volume the blends bind, the view's words on it — is the renderer's and the lighting's
// (`./engine.ts`, `lighting/translucency/`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import {
  askTranslucentLightVolume,
  encodeTranslucentLightVolume,
  prepareTranslucentLightVolumeMarks,
} from './frame.ts'
import { encodeTranslucentLightVolumeSpheres } from './debugSpheres.ts'
import { lendVolumeMarks } from './marksLent.ts'
import { releaseTranslucentLightVolume } from './release.ts'

export { prepareTranslucentLightVolume } from './volumePrograms.ts'

/** The volume's compute pass, after the lit surfaces, as the renderer's step ran it. */
const volumeRun = new ComputeRun()

export const passSlot: PassSlotCode = {
  encode(rt, point, { device, encoder, cam }) {
    if (point === 'overTransparents') {
      encodeTranslucentLightVolumeSpheres(rt, device, encoder, cam)
      return
    }
    encodeTranslucentLightVolume(rt, device, volumeRun.begin(encoder), cam)
    volumeRun.end()
  },
  // The volume's pipelines, once a scene's surfaces are lit from it: the first image of a
  // preparation has them made, an image after it swaps them in (`askVolumeStages`).
  ask: askTranslucentLightVolume,
  release: releaseTranslucentLightVolume,
}

lendVolumeMarks(prepareTranslucentLightVolumeMarks)
