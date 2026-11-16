// THE FOG'S CODE, the `fog` family (`session/host/families.ts`): the volumetric fog's and the local
// fog volumes' own passes, encoded at the pass slots' points where the renderer called them before
// they moved — the local volumes of the view published in the light buffer and their lists' buffer
// made once the lights are pushed (`lightsPushed`), their lists over each tile culled once the depth
// pyramid is built (`depthPyramidBuilt`), the sky light's term in them once its read uniform is
// written (`skyLightWritten`), the sun's light function for the volume before the volume is built
// (`beforeFog`, after the sampled lighting's) —, the volume's pipelines asked at the frame's entry of
// an image that builds it, a quiet view drawn again while the sun's function waits, and what the
// module's stop and a session's close give back, as the pass slots call them once the family
// arrived (`frame/slots/run.ts`); and, lent to the renderer's encode of the fog as it loads
// (`lendFogVolume`), the volume itself. What the frame reads of the fog while this is absent — its
// row, the cubemap, the view block, the read the programs bind and its stand-ins — is the renderer's
// and the lighting's (`./engine.ts`, `lighting/fog/`, `frame/render/encodeFogVolume.ts`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { imageFogMedium } from '../../frame/render/encodeFogVolume.ts'
import { encodeLocalFog, encodeLocalFogSky, prepareLocalFog } from './encodeLocalFog.ts'
import { encodeSunFogFunction, sunFogWaiting } from './sunFunction/frame.ts'
import { askFogVolume, encodeFogVolumePass } from './volumePass.ts'
import { lendFogVolume } from './volumeLent.ts'
import { releaseFog } from './release.ts'
import { fogRuns } from './world/gate.ts'

/** The compute passes of the local volumes' steps, each a run of its own on the point's encoder, as
 *  the renderer's pre-light step ran them. */
const compute = new ComputeRun()

export const passSlot: PassSlotCode = {
  encode(rt, point, { device, encoder, cam }) {
    // The module off: nothing drawn nor published, the stop having given back what the views held
    // and emptied the light buffer's local volumes (`releaseFog`); no volume is built for the sun's
    // function either, whose medium the module's word holds back (`sceneMedium`).
    if (!fogRuns(rt.context)) return
    if (point === 'lightsPushed') {
      prepareLocalFog(rt, device, cam)
      return
    }
    if (point === 'beforeFog') {
      // The medium the pre-light step resolved for the image, which the volume is built of next.
      encodeSunFogFunction(rt, device, encoder, cam, imageFogMedium())
      return
    }
    const steps = compute.begin(encoder)
    if (point === 'depthPyramidBuilt') encodeLocalFog(rt, device, steps)
    else encodeLocalFogSky(rt, device, steps)
    compute.end()
  },
  // The volume's pipelines, once the image builds it: the first image of a preparation has them
  // made.
  ask: askFogVolume,
  drawsAgain: sunFogWaiting,
  release: releaseFog,
}

lendFogVolume(encodeFogVolumePass)
