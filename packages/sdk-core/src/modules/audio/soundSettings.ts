/** The volume a sound is heard in at full level, its falloff measured from its edge. */
export type SoundShape = 'sphere' | 'capsule' | 'box' | 'cone'

/** How the level falls over the falloff distance; `custom` reads `customCurve`; `pointSource` is
 *  the inverse distance law of a source in the open air referenced at the shape's edge — the level
 *  `radius / (radius + d)` `d` metres past it, 6 dB each time the distance from its centre doubles —,
 *  faded to silence over the falloff's last tenth; along a cone's angle, which has no radius, it falls
 *  in a straight line. */
export type SoundCurve =
  'linear' | 'logarithmic' | 'inverse' | 'logReverse' | 'naturalSound' | 'pointSource' | 'custom'

/** What the natural falloff does past its distance: carry on falling, fall silent, or hold its level. */
export type NaturalFalloff = 'continues' | 'silent' | 'hold'

/** Which sound of a full concurrency group gives way to a new one. */
export type ConcurrencyRule =
  | 'preventNew'
  | 'stopOldest'
  | 'stopFarthestThenPreventNew'
  | 'stopFarthestThenOldest'
  | 'stopLowestPriority'
  | 'stopQuietest'
  | 'stopLowestPriorityThenPreventNew'

/**
 * How a sound fades, turns and muffles round the listener, in metres, degrees, seconds and hertz.
 * Every field is optional and takes its default when
 * absent. The engine reads the object each time it hears the sound — whenever the sound, the
 * listener or a field the sound carries moved —: a field written in place is heard at the next
 * frame, a whole object written to `sound.attenuation` at once.
 */
export interface SoundAttenuation {
  /** Whether the level falls with the distance, along `curve`. @defaultValue true */
  attenuate?: boolean
  /** Whether the sound is heard from its side of the listener (a panner places it); `false` hears it
   *  in the middle, wherever it stands. @defaultValue true */
  spatialize?: boolean
  /** The volume heard at full level. @defaultValue "sphere" */
  shape?: SoundShape
  /** Metres at full level: the sphere's radius, the capsule's, the cone's length. @defaultValue 4
   *  @unit metres */
  radius?: number
  /** A capsule's metres from its centre to each end, along the node's up (`+y`); a capsule no
   *  taller than its radius is a sphere. @defaultValue 4 @unit metres */
  halfHeight?: number
  /** A box's half sizes in metres along the node's axes, at full level. @defaultValue [4, 4, 4]
   *  @unit metres */
  extent?: readonly [number, number, number]
  /** A cone's degrees off the node's forward (`-z`, as a light aims) heard at full level.
   *  @defaultValue 30 @unit degrees */
  coneAngle?: number
  /** A cone's degrees past `coneAngle` over which it fades out. @defaultValue 30 @unit degrees */
  coneFalloffAngle?: number
  /** Metres behind the node, along its forward, the cone starts from. @defaultValue 0
   *  @unit metres */
  coneOffset?: number
  /** A cone's sphere of its own round its apex, heard whatever the angle: its radius in metres, 0
   *  for none. @defaultValue 0 @unit metres */
  coneSphereRadius?: number
  /** Metres over which the cone's sphere fades out. @defaultValue 0 @unit metres */
  coneSphereFalloff?: number
  /** Metres past the shape over which the level falls to silence (`curve`). @defaultValue 36
   *  @unit metres */
  falloffDistance?: number
  /** How the level falls over `falloffDistance`. @defaultValue "linear" */
  curve?: SoundCurve
  /** The `custom` curve: pairs of the distance's share of the falloff (0 at the shape's edge, 1 at
   *  its end) and the level there, from 0 to 1, in increasing distance; joined by straight lines and
   *  held past both ends. @defaultValue [0, 1, 1, 0] */
  customCurve?: readonly number[]
  /** The `naturalSound` curve's decibels at the end of the falloff, -60 to 0. @defaultValue -60
   *  @unit decibels */
  dbAtMax?: number
  /** What the `naturalSound` curve does past the falloff; a box is silent there whatever this says.
   *  @defaultValue "continues" */
  falloffMode?: NaturalFalloff
  /** Whether a low-pass filter closes with the distance (the air's absorption): inaudible until
   *  `lpfFrequencyAtMin` or `lpfFrequencyAtMax` is lowered. @defaultValue false */
  airAbsorption?: boolean
  /** Metres past the shape's first extent where the air's filter starts closing. @defaultValue 30
   *  @unit metres */
  lpfDistanceMin?: number
  /** Metres past the shape's first extent where it reaches `lpfFrequencyAtMax`. @defaultValue 60
   *  @unit metres */
  lpfDistanceMax?: number
  /** The air's cutoff in hertz at `lpfDistanceMin`, 20 to 20000. @defaultValue 20000 @unit hertz */
  lpfFrequencyAtMin?: number
  /** The air's cutoff in hertz at `lpfDistanceMax`, 20 to 20000. @defaultValue 20000 @unit hertz */
  lpfFrequencyAtMax?: number
  /** Whether the cutoff moves along the frequencies' log scale between the two distances, as the
   *  ear hears it, rather than in a straight line. @defaultValue false */
  logFrequencyScaling?: boolean
  /** Whether the sound is muffled and lowered while something blocks the line to the listener
   *  (`world.listener.trace`, asked every `sound.occlusionInterval` seconds): inaudible until
   *  `occlusionVolume` or `occlusionLowPass` is lowered. @defaultValue false */
  occlusion?: boolean
  /** The cutoff in hertz while occluded, 20 to 20000. @defaultValue 20000 @unit hertz */
  occlusionLowPass?: number
  /** The level's multiplier while occluded, 0 to 1. @defaultValue 1 */
  occlusionVolume?: number
  /** Seconds the sound takes to go into or out of its occlusion. @defaultValue 0.1 @unit seconds */
  occlusionInterpolation?: number
  /** Whether the sound is heard through the reverb of the audio volume the listener stands in.
   *  @defaultValue true */
  reverbSend?: boolean
  /** The reverb's share of the sound at `reverbDistanceMin` and nearer, 0 to 1. @defaultValue 0.3 */
  reverbWetLevelMin?: number
  /** The reverb's share at `reverbDistanceMax` and farther, 0 to 1. @defaultValue 0.95 */
  reverbWetLevelMax?: number
  /** Metres from the listener where the reverb's share starts growing; left out, `radius`.
   *  @defaultValue null @unit metres */
  reverbDistanceMin?: number
  /** Metres from the listener where it reaches `reverbWetLevelMax`; left out, `radius` plus
   *  `falloffDistance`. @defaultValue null @unit metres */
  reverbDistanceMax?: number
  /** Whether the sound is louder, nearer and of higher priority while the listener faces it: in
   *  focus within `focusAzimuth` degrees of the listener's forward, out of it past
   *  `nonFocusAzimuth`, between the two in part. @defaultValue false */
  focus?: boolean
  /** Degrees off the listener's forward within which the sound is in focus. @defaultValue 30
   *  @unit degrees */
  focusAzimuth?: number
  /** Degrees off the listener's forward past which it is out of focus. @defaultValue 60
   *  @unit degrees */
  nonFocusAzimuth?: number
  /** The distance's multiplier in focus: under 1 heard as nearer. @defaultValue 1 */
  focusDistanceScale?: number
  /** The distance's multiplier out of focus. @defaultValue 1 */
  nonFocusDistanceScale?: number
  /** The level's multiplier in focus. @defaultValue 1 */
  focusVolume?: number
  /** The level's multiplier out of focus. @defaultValue 1 */
  nonFocusVolume?: number
  /** The priority's multiplier in focus (`sound.priority`). @defaultValue 1 */
  focusPriorityScale?: number
  /** The priority's multiplier out of focus. @defaultValue 1 */
  nonFocusPriorityScale?: number
}

/**
 * A group of sounds that play together at most `maxCount` at a time: the sounds that carry one
 * same object (`sound.concurrency`) form one group.
 * A sound starting in a full group makes room by `rule`, or does not start.
 */
export interface SoundConcurrency {
  /** How many of the group's sounds play at once. @defaultValue 16 */
  maxCount?: number
  /** Which sound gives way when a new one would pass `maxCount`. @defaultValue "stopFarthestThenOldest" */
  rule?: ConcurrencyRule
  /** Whether the count is kept per node the sounds hang on, rather than for the whole group.
   *  @defaultValue false */
  limitToOwner?: boolean
  /** Seconds after a start of the group during which another start of it is refused, 0 never.
   *  @defaultValue 0 @unit seconds */
  retriggerTime?: number
}

/**
 * The reverb of an audio volume, heard while the listener stands in it: early reflections the engine
 * computes from the volume's own size, then the late tail, on 0-to-1 scales and seconds.
 */
export interface SoundReverb {
  /** Whether the volume puts a reverb on the listener standing in it. @defaultValue true */
  apply?: boolean
  /** The reverb's level, 0 to 1. @defaultValue 0.5 */
  volume?: number
  /** Seconds the reverb takes to come in or go out as the listener crosses the volume's edge. @defaultValue 2
   *  @unit seconds */
  fadeTime?: number
  /** Seconds between the direct sound and the first reflection, 0 to 0.3. @defaultValue 0.007
   *  @unit seconds */
  reflectionsDelay?: number
  /** The early reflections' level, 0 to 3.16. @defaultValue 0.05 */
  reflectionsGain?: number
  /** How much the reflections keep of the trebles, 0 to 1. @defaultValue 0.89 */
  gainHF?: number
  /** Seconds between the first reflections and the late tail, 0 to 0.1. @defaultValue 0.011
   *  @unit seconds */
  lateDelay?: number
  /** Seconds the tail takes to fall by 60 decibels, 0.1 to 20. @defaultValue 1.49 @unit seconds */
  decayTime?: number
  /** How long the trebles last against the bass, 0.1 to 2: under 1, a soft room. @defaultValue 0.83 */
  decayHFRatio?: number
  /** How thick the tail is, 0 to 1: lower is grainier. @defaultValue 1 */
  density?: number
  /** How smooth the tail is, 0 to 1: lower is grainier. @defaultValue 1 */
  diffusion?: number
  /** The tail's level, 0 to 10. @defaultValue 1.26 */
  lateGain?: number
  /** The reverb's overall level, 0 to 1. @defaultValue 0.32 */
  gain?: number
  /** How much of the trebles the air keeps through the tail, 0 to 1. @defaultValue 0.994 */
  airAbsorptionGainHF?: number
}

/**
 * How an audio volume's walls sound: what the listener inside it hears of the sounds outside
 * (`exterior…`), and what the listener outside hears of the sounds inside (`interior…`).
 */
export interface SoundAmbientZone {
  /** Inside: the level of the sounds outside, 0 to 1. @defaultValue 1 */
  exteriorVolume?: number
  /** Seconds to reach it. @defaultValue 0.5 @unit seconds */
  exteriorTime?: number
  /** Inside: the cutoff in hertz on the sounds outside. @defaultValue 20000 @unit hertz */
  exteriorLPF?: number
  /** Seconds to reach it. @defaultValue 0.5 @unit seconds */
  exteriorLPFTime?: number
  /** Outside: the level of the sounds inside, 0 to 1. @defaultValue 1 */
  interiorVolume?: number
  /** Seconds to reach it. @defaultValue 0.5 @unit seconds */
  interiorTime?: number
  /** Outside: the cutoff in hertz on the sounds inside. @defaultValue 20000 @unit hertz */
  interiorLPF?: number
  /** Seconds to reach it. @defaultValue 0.5 @unit seconds */
  interiorLPFTime?: number
}
