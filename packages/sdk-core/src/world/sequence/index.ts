// The sequence player's public face: the types of a sequence, its tracks, keys and curves a page names.
// Types alone: its code loads with the cinematics family.
export type * from './sequenceTypes.ts'
export type { ParticlesTrack, SequenceParticleEffect } from './particlesTrack.ts'
export type {
  CurveKey,
  CurveSpec,
  Extrapolation,
  KeyInterpolation,
  KeyTangentMode,
  KeyWeightMode,
  StepKey,
  StepSpec,
} from './keys.ts'
export type { SequenceCurve } from './curve.ts'
