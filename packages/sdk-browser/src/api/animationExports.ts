// The animation family's exports: clips and mixers, and the sequencer and the cine camera of the
// cinematics family — their code fetched on first use, so the CDN core holds none of it
// (`../cinematics/cinematicsCode.ts`); their types alone here.
export type {
  Clip,
  Track,
  TrackBinding,
  TrackKind,
} from '../../../sdk-core/src/world/animation/clip.ts'
export { Action, Mixer, advanceMixers } from '../../../sdk-core/src/world/animation/mixer.ts'
export {
  animation,
  type CineCalls,
  type CineCamera,
  type SequenceCalls,
} from './cinematicsFamily.ts'
export type * from '../../../sdk-core/src/world/sequence/sequenceTypes.ts'
export type {
  CurveKey,
  CurveSpec,
  Extrapolation,
  KeyInterpolation,
  KeyTangentMode,
  KeyWeightMode,
  StepKey,
  StepSpec,
} from '../../../sdk-core/src/world/sequence/keys.ts'
export type { SequenceCurve } from '../../../sdk-core/src/world/sequence/curve.ts'
export type { CineCameraOptions } from '../../../sdk-core/src/world/camera/cine/cineCamera.ts'
export type {
  CineLensField,
  FocusMethod,
} from '../../../sdk-core/src/world/camera/cine/lensFields.ts'
