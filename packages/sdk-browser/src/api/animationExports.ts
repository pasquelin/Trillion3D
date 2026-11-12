// The animation family's exports: clips and mixers, the animation graph of its own family, and the
// sequencer and the cine camera of the cinematics family — their code fetched on first use, so the
// CDN core holds none of it (`../animation/graphCode.ts`, `../cinematics/cinematicsCode.ts`); their
// types alone here.
export type {
  Clip,
  ClipEvent,
  ClipMoment,
  Track,
  TrackBinding,
  TrackKind,
} from '../../../sdk-core/src/world/animation/clip.ts'
export {
  Action,
  Mixer,
  type RootMotion,
  advanceMixers,
  type MontageOptions,
} from '../../../sdk-core/src/world/animation/mixer.ts'
export type { ClipMoments } from '../../../sdk-core/src/world/animation/family.ts'
export { animation, type AnimationGraphCalls } from './animationFamily.ts'
export type {
  AnimationGraph,
  GraphBlendSample,
  GraphBlendSpace,
  GraphBody,
  GraphCondition,
  GraphDefinition,
  GraphParameter,
  GraphState,
  GraphTransition,
} from '../../../sdk-core/src/world/animation/graph/graphTypes.ts'
export type { CineCalls, CineCamera, SequenceCalls } from './cinematicsFamily.ts'
export type * from '../../../sdk-core/src/world/sequence/sequenceTypes.ts'
export type {
  ParticlesTrack,
  SequenceParticleEffect,
} from '../../../sdk-core/src/world/sequence/particlesTrack.ts'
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
