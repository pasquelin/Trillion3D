// The sampled lighting's door to the renderer: what it reads of the module while its code may be
// absent — its settings as the frame decides from them (the nearest translucent layer it lights, the
// transparents' front pass drawn before the shadow maps' marking, the lit contract's cuts, the shadow
// caster views' rays), read through the module's word (`./sampledRead.ts`), and what its code leaves
// the other owners (the samples the shadow maps' marking reads, the fog's volume the fog's scatter and
// the translucency volume's injection read), none while it is absent (`./sampledOutputs.ts`). What
// the lighting compiles of the sampled lighting whatever the module says — the samples' bindings,
// layout and words, the texts the shadows', the fog's, the translucency volume's and the blend's
// programs read — is no part of it (`lighting/lightSampling/`).
export {
  drawsFrontBeforeSampledMarking,
  lightsFrontLayer,
  sampledLightsKey,
} from './sampledRead.ts'
export {
  sampledMarkingFrontSamples,
  sampledMarkingSamples,
  sampledVolumeFog,
} from './sampledOutputs.ts'
export { castersTraced } from './debug/casters/castersGate.ts'
export type { SampledVolumeBinding } from './volume.ts'
