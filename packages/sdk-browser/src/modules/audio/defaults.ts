import type {
  SoundAmbientZone,
  SoundAttenuation,
  SoundConcurrency,
  SoundReverb,
} from '../../../../sdk-core/src/modules/audio/soundSettings.ts'
import type { SoundClassMix } from './mix.ts'

/** The highest and lowest cutoff a filter takes, in hertz: the highest leaves the sound open. */
export const MAX_FILTER = 20000
export const MIN_FILTER = 20
/** The `Q` of every low-pass, in the decibels a Web Audio low-pass reads it in: Butterworth's
 *  `1/√2`, flat to its cutoff, its gain never above 1 — the Web Audio default (1 dB) lifts the
 *  cutoff by a quarter, which a feedback line rings on. The reference's filters are one-pole. */
export const FLAT_Q = 20 * Math.log10(Math.SQRT1_2)
/** The time constant an edge — a source let go or started inside its buffer, a world let go — is
 *  eased over, and the seconds after which what was eased out is stopped: the reference's stop fade
 *  of 512 frames (`FMixerSource::Stop`), so nothing steps the wave. */
export const EDGE = 0.003
export const EDGE_END = 0.012

/** The attenuation a sound with every field left out has: the reference editor's, in metres. The
 *  reverb's two distances are read from the shape where absent (`reverbDistances`). */
export const ATTENUATION: Required<
  Omit<SoundAttenuation, 'reverbDistanceMin' | 'reverbDistanceMax'>
> = {
  attenuate: true,
  spatialize: true,
  shape: 'sphere',
  radius: 4,
  halfHeight: 4,
  extent: [4, 4, 4],
  coneAngle: 30,
  coneFalloffAngle: 30,
  coneOffset: 0,
  coneSphereRadius: 0,
  coneSphereFalloff: 0,
  falloffDistance: 36,
  curve: 'linear',
  customCurve: [0, 1, 1, 0],
  dbAtMax: -60,
  falloffMode: 'continues',
  airAbsorption: false,
  lpfDistanceMin: 30,
  lpfDistanceMax: 60,
  lpfFrequencyAtMin: MAX_FILTER,
  lpfFrequencyAtMax: MAX_FILTER,
  logFrequencyScaling: false,
  occlusion: false,
  occlusionLowPass: MAX_FILTER,
  occlusionVolume: 1,
  occlusionInterpolation: 0.1,
  reverbSend: true,
  reverbWetLevelMin: 0.3,
  reverbWetLevelMax: 0.95,
  focus: false,
  focusAzimuth: 30,
  nonFocusAzimuth: 60,
  focusDistanceScale: 1,
  nonFocusDistanceScale: 1,
  focusVolume: 1,
  nonFocusVolume: 1,
  focusPriorityScale: 1,
  nonFocusPriorityScale: 1,
}

/** A concurrency group's defaults: the reference editor's. */
export const CONCURRENCY: Required<SoundConcurrency> = {
  maxCount: 16,
  rule: 'stopFarthestThenOldest',
  limitToOwner: false,
  retriggerTime: 0,
}

/** An audio volume's reverb with every field left out: the reference editor's reverb effect. */
export const REVERB: Required<SoundReverb> = {
  apply: true,
  volume: 0.5,
  fadeTime: 2,
  reflectionsDelay: 0.007,
  reflectionsGain: 0.05,
  gainHF: 0.89,
  lateDelay: 0.011,
  decayTime: 1.49,
  decayHFRatio: 0.83,
  density: 1,
  diffusion: 1,
  lateGain: 1.26,
  gain: 0.32,
  airAbsorptionGainHF: 0.994,
}

/** Walls that change nothing: every level 1, every cutoff open. */
export const ZONE: Required<SoundAmbientZone> = {
  exteriorVolume: 1,
  exteriorTime: 0.5,
  exteriorLPF: MAX_FILTER,
  exteriorLPFTime: 0.5,
  interiorVolume: 1,
  interiorTime: 0.5,
  interiorLPF: MAX_FILTER,
  interiorLPFTime: 0.5,
}

/** A sound class no page mixed: its sounds at their own level and pitch, a new level at once. */
export const MIX: Required<SoundClassMix> = { volume: 1, pitch: 1, fadeTime: 0 }

/** `settings[key]`, or its default where it is absent. */
export const read = <T extends object, K extends keyof T>(
  settings: T | null | undefined,
  defaults: { readonly [P in K]-?: Exclude<T[P], undefined> },
  key: K,
): Exclude<T[K], undefined> => (settings?.[key] ?? defaults[key]) as Exclude<T[K], undefined>
