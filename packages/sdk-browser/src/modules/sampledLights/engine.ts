// The sampled lighting's door to the renderer: what it reads of the module while its code may be
// absent — its row of the pass slots (`SAMPLED_LIGHTS_SLOT`), decided by the module's word and the
// settings (`./wanted.ts`); its settings as the frame decides from them (the nearest translucent
// layer it lights, the transparents' front pass drawn before the shadow maps' marking, the lit
// contract's cuts, the shadow caster views' rays), read through the module's word (`./sampledRead.ts`), and what its code leaves
// the other owners (the samples the shadow maps' marking reads, the fog's volume the fog's scatter and
// the translucent light volume's injection read) and lends them as it arrives (the translucent light volume's
// own cells, the hair strands' draws), none while it is absent (`./sampledOutputs.ts`). Its code —
// the passes, their programs, the views' histories and the debug views — is the `sampledLights`
// family's (`./sampledLightsCode.ts`), fetched by the first image that wants it. What
// the lighting compiles of the sampled lighting whatever the module says — the samples' bindings,
// layout and words, the texts the shadows', the fog's, the translucent light volume's and the blend's
// programs read — is no part of it (`lighting/lightSampling/`).
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { sampledLightsWanted } from './wanted.ts'

export {
  drawsFrontBeforeSampledMarking,
  lightsFrontLayer,
  sampledLightsKey,
  samplesSuns,
  unlitSampledCutsOff,
} from './sampledRead.ts'
export {
  encodeHairSamples,
  frontLightPacked,
  sampledHairLit,
  sampledMarkingFrontSamples,
  sampledMarkingSamples,
  sampledTranslucencyCells,
  sampledVolumeFog,
} from './sampledOutputs.ts'
export type { SampledHair } from './sampledOutputs.ts'
export { castersTraced } from './debug/casters/castersGate.ts'
export type { SampledVolumeBinding } from './volume.ts'

/** The sampled lighting's row of the pass slots: drawn at five points — the lights' power at the head
 *  of the lighting (`lightingHead`), the samples before the shadow maps' pages are marked
 *  (`beforeMarking`), the fog's volume before the fog is built (`beforeFog`), the surfaces and the
 *  nearest translucent layer once the lit pass's resources are resolved, before its program is bound (`litPass`), and its debug
 *  views over the image (`overImage`) —; wanted where the view is lit by it (`sampledLightsWanted`).
 *  It fills the light it leaves the local lights' pass (`DirectLightResources.sampledLight`): none
 *  while its code is absent, else the light its code last left the view, which its `litPass` point
 *  writes again for the image, as it did before it moved; the lit contract's cuts stay off until
 *  that code lit a pass (`sampledLightsKey`). It owes no settling and publishes no metric. */
export const SAMPLED_LIGHTS_SLOT: PassSlot = {
  family: 'sampledLights',
  points: ['lightingHead', 'beforeMarking', 'beforeFog', 'litPass', 'overImage'],
  fills: ['sampledLight'],
  wanted: sampledLightsWanted,
}
