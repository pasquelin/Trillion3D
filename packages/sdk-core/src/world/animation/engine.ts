/**
 * The animation's light door to the rest of the engine, in the core: the clips and the skeleton —
 * data of the object model a mesh, a model, the deformation, the glTF reader and writer and the
 * ragdolls read whatever the module says —, the core's family of clips and mixers the page's adds
 * to, the mixer's calls a ragdoll's get-up and the glTF export make, the record of the mixers' rich
 * update the page's family loader fetches it through (`richUpdate`), the list a root holds, the
 * animation banks' clock, the blend a ragdoll's pose is drawn over by, and the view the mixers hold
 * their rigs in. All of it is in the base download already; the graph and the mixers' rich update
 * load behind the code families (`check:module-borders`).
 */
export { animation } from './family.ts'
export {
  isWindow,
  trackWidth,
  type Clip,
  type ClipEvent,
  type Track,
  type TrackKind,
} from './clip.ts'
export { Mixer, playingOn, resolve, richUpdate, type Action } from './mixer.ts'
export { PALETTE_FLOATS, paletteReach, paletteStretch, Skeleton } from './skeleton.ts'
export { sample } from './sample.ts'
export { createBankClock, type BankClock } from './bankClock.ts'
export { rootHeldList } from './rootHeld.ts'
export { drawOver, type HeldUnder } from './blend.ts'
export { viewScene } from './mixerHold.ts'
