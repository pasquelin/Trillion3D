// What a page writes to make a sequence, and what it plays it by: Unreal's Level Sequence — its
// range, settings and tracks (properties, transforms, colours, steps, events, sound, animation,
// camera cuts, particles) and its player; types alone, played by the cinematics family.
import type { Clip } from '../animation/clip.ts'
import type { ParticlesTrack } from './particlesTrack.ts'
import type { Camera } from '../camera/camera.ts'
import type { Object3D } from '../object/object3d.ts'
import type { CurveSpec, StepSpec } from './keys.ts'

/** What a track leaves once its sequence stops or ends: the values its last frame wrote
 *  (`'keep'`, Unreal's Keep State), or those it found before it first wrote (`'restore'`, Unreal's
 *  Restore State, its project default and this one's). A sequence paused at its end keeps both. */
export type Completion = 'keep' | 'restore'

/** A property a track writes: an object and the path of a field under it, `'intensity'`,
 *  `'material.opacity'`, `'position.x'` — read once, when the sequence is made. */
export interface PropertyBinding {
  /** The object the path starts from. */
  target: object
  /** The field, dotted through the objects that hold it. */
  property: string
  /** What is left once the sequence stops or ends; `'restore'` by default. */
  completion?: Completion
}

/** A number written from a curve (Unreal's Float and Double tracks): `light.intensity`,
 *  `camera.focalLength`, `material.opacity`. */
export interface NumberTrack extends PropertyBinding {
  /** The track's kind, `'number'`: a curve of numbers. */
  readonly kind: 'number'
  /** The curve. */
  channel: CurveSpec
}

/** A boolean held from key to key (Unreal's Bool track): `visible`, `castShadow`. */
export interface BoolTrack extends PropertyBinding {
  /** The track's kind, `'bool'`: a value that is true or false over time. */
  readonly kind: 'bool'
  /** The steps. */
  channel: StepSpec<boolean>
}

/** One value of a list held from key to key (Unreal's Byte and Enum tracks): a property that
 *  takes a name or a number of a list. */
export interface EnumTrack extends PropertyBinding {
  /** The track's kind, `'enum'`: one of a fixed set of values over time. */
  readonly kind: 'enum'
  /** The values the property takes: every key holds one of them. */
  values: readonly (string | number)[]
  /** The steps. */
  channel: StepSpec<string | number>
}

/** A colour of three curves (Unreal's Color track), linear: a light's or a material's `color`. A
 *  channel left out keeps the colour's own component. */
export interface ColorTrack extends PropertyBinding {
  /** The track's kind, `'color'`: a colour over time. */
  readonly kind: 'color'
  /** The red, green and blue curves. */
  channels: { r?: CurveSpec; g?: CurveSpec; b?: CurveSpec }
}

/** Three curves of a vector, each one left out keeping the object's own component. */
export interface AxisCurves {
  /** The first component's curve. */ x?: CurveSpec
  /** The second component's curve. */ y?: CurveSpec
  /** The third component's curve. */ z?: CurveSpec
}

/** A node's place, turn and size of nine curves (Unreal's 3D Transform track). */
export interface TransformTrack {
  /** The track's kind, `'transform'`: the position, rotation and scale of an object over time. */
  readonly kind: 'transform'
  /** The node it moves. */
  target: Object3D
  /** Its position, in its parent's frame. */
  position?: AxisCurves
  /** Its rotation's three angles, in degrees as Unreal keys them, in the node's Euler order. */
  rotation?: AxisCurves
  /** Its scale. */
  scale?: AxisCurves
  /** What is left once the sequence stops or ends; `'restore'` by default. */
  completion?: Completion
}

/** An event at an instant: the head passing it tells `sequence.onEvent`. */
export interface SequenceEventKey {
  /** When, in seconds. */ time: number
  /** What a listener tests. */ name: string
  /** What it hands the listener, as it is. */ payload?: unknown
}

/** An event told at every frame the head stands within a span (Unreal's Event Repeater section). */
export interface SequenceEventRepeater {
  /** Its first second. */ start: number
  /** Its last second. */ end: number
  /** What a listener tests. */ name: string
  /** What it hands the listener, as it is. */ payload?: unknown
}

/** Events the head tells as it plays past them (Unreal's Event track, trigger and repeater
 *  sections): a key is told once each time the head sweeps over it, in the order played. */
export interface EventTrack {
  /** The track's kind, `'event'`: points in time at which an event fires. */
  readonly kind: 'event'
  /** The events at an instant. */
  keys: readonly SequenceEventKey[]
  /** The events of a span. */
  repeaters?: readonly SequenceEventRepeater[]
  /** Whether playing forwards tells them; true by default, as Unreal's. */
  fireForwards?: boolean
  /** Whether playing backwards tells them; true by default, as Unreal's. */
  fireBackwards?: boolean
}

/**
 * The sound a track plays: the engine's `Sound`, made with `autoplay: false` (`object.sound`). The
 * track starts it at an offset, seeks it after a jump, stops it, and writes its volume and pitch.
 */
export interface SequenceSoundVoice {
  /** Starts `offset` seconds into the sound. */ play(offset: number): void
  /** Stops it. */ stop(): void
  /** Jumps to `offset` seconds into the sound, playing on. */ seek(offset: number): void
  /** Its loudness, 1 the sound's own. */ volume: number
  /** Its pitch, 1 the sound's own. */ pitch: number
  /** Seconds of the clock it plays on now: the head's seconds since the last play or seek against
   *  this clock's are its drift, whatever its pitch; a voice without one is never resynced. */
  readonly clock?: number
}

/** One sound of an audio track (Unreal's Audio section). */
export interface AudioSection {
  /** Its first second. */ start: number
  /** Its last second: the sound stops there. */ end: number
  /** The sound. */ voice: SequenceSoundVoice
  /** Seconds of the sound skipped at its start; 0 by default. */ offset?: number
  /** Whether the voice loops: a looping voice is never resynced; false by default. */
  loop?: boolean
  /** Its volume curve, 1 where it gives none. */ volume?: CurveSpec
  /** Its pitch curve, 1 where it gives none. */ pitch?: CurveSpec
  /** Seconds its volume rises over from its start; 0 by default. */ easeIn?: number
  /** Seconds its volume falls over to its end; 0 by default. */ easeOut?: number
}

/** Sounds played on the sequence's clock (Unreal's Audio track): heard while the head plays
 *  forwards inside a section, from the right place, again from a jump's; silent when paused. */
export interface AudioTrack {
  /** The track's kind, `'audio'`: a sound played over time. */
  readonly kind: 'audio'
  /** Its sounds. */
  sections: readonly AudioSection[]
}

/** An action of a model's mixer as an animation track drives it: the engine's `Action`, a layer
 *  over the model's own animation (`action.layer`). */
export interface SequenceAction {
  /** The layer it replaces the ones under: higher over lower. */ layer: number
  /** Seconds into its clip. */ time: number
  /** How much it counts, 0 to 1. */ weight: number
  /** Its own clock's speed: the track holds it at 0 and writes `time`. */ timeScale: number
  /** What its clip does at its end: the track holds it there (`'once'`). */
  loop: 'once' | 'repeat' | 'pingpong'
  /** Starts it. */ play(): unknown
  /** Stops it. */ stop(): unknown
}

/** A model's mixer as an animation track drives it: the engine's `Mixer`, one action for each
 *  section, two sections of one clip each their own (`instance`). */
export interface SequenceMixer {
  /** The action of `clip` for one section. */
  clipAction(clip: Clip, options: { instance: unknown }): SequenceAction
  /** @internal Lets go of a section's action once its sequence is disposed (`Mixer._forget`). */
  _forget?(action: SequenceAction): void
}

/** One clip of an animation track (Unreal's Skeletal Animation section). */
export interface AnimationSection {
  /** The clip. */ clip: Clip
  /** Its first second. */ start: number
  /** Its last second. */ end: number
  /** Seconds of the clip cut at its start; 0 by default. */ startOffset?: number
  /** Seconds of the clip cut at its end; 0 by default. */ endOffset?: number
  /** Seconds into the cut clip its first lap starts at; 0 by default. */
  firstLoopStartOffset?: number
  /** Its speed, above 0; 1 by default. */ playRate?: number
  /** Whether the clip plays backwards; false by default. */ reverse?: boolean
  /** Whether it starts again past the cut clip's end, else holds it; by default when the section
   *  lasts longer than the cut clip at its speed. */
  loop?: boolean
  /** Seconds its weight rises over from its start (Unreal's ease in, linear); 0 by default. */
  easeIn?: number
  /** Seconds its weight falls over to its end; 0 by default. */ easeOut?: number
  /** Its weight curve, 1 where it gives none (Unreal's Weight channel). */ weight?: CurveSpec
}

/**
 * Clips on a model's mixer at the head (Unreal's Skeletal Animation track): each section's clip at
 * its time, weighted by its ease and weight, on a layer over the model's own animation — weight 0
 * between sections and around them gives the model its own animation back. Never the mixer's clock:
 * the pose depends on the head alone, so a scrub, a step and a render agree.
 */
export interface AnimationTrack {
  /** The track's kind, `'animation'`: an animation of an object played over time. */
  readonly kind: 'animation'
  /** The model's mixer. */
  mixer: SequenceMixer
  /** The layer its actions take; 100 by default, over a model's own animation at 0. */
  layer?: number
  /** Its clips. */
  sections: readonly AnimationSection[]
  /** What is left once the sequence stops or ends: `'restore'` (the default) gives the model its own
   *  animation, `'keep'` holds the last pose. */
  completion?: Completion
}

/** One shot of a camera cut track. */
export interface CameraCutSection {
  /** Its first second. */ start: number
  /** Its last second. */ end: number
  /** The camera it looks through. */ camera: Camera
}

/** What a camera cut track lends its cameras to: a world (`world.camera`). */
export interface SequenceView {
  /** The camera it draws through. */
  camera: Camera
}

/** The cameras a view looks through (Unreal's Camera Cut track): the shot under the head, the
 *  view's own camera between shots, and given back when the sequence stops or ends. */
export interface CameraCutTrack {
  /** The track's kind, `'cameraCut'`: a switch to a camera at a point in time. */
  readonly kind: 'cameraCut'
  /** The view. */
  view: SequenceView
  /** Its shots. */
  sections: readonly CameraCutSection[]
  /** What is left once the sequence stops or ends: `'restore'` (the default) gives the view its own
   *  camera back, `'keep'` leaves the last shot on. */
  completion?: Completion
}

/** One track of a sequence. */
export type SequenceTrack =
  | NumberTrack
  | BoolTrack
  | EnumTrack
  | ColorTrack
  | TransformTrack
  | EventTrack
  | AudioTrack
  | AnimationTrack
  | CameraCutTrack
  | ParticlesTrack

/** A sequence as a page writes it: its playback range and settings, and its tracks
 *  (Unreal's Level Sequence and its `FMovieSceneSequencePlaybackSettings`). */
export interface SequenceSpec {
  /** The playback range's first second; 0 by default. */
  start?: number
  /** The playback range's last second. */
  end: number
  /** Its speed, above 0; 1 by default. */
  playRate?: number
  /** How many times it plays again after the first: 0 by default, −1 forever. */
  loopCount?: number
  /** Whether it pauses on its last frame rather than ending (no completion then); false by default. */
  pauseAtEnd?: boolean
  /** Its tracks. */
  tracks: readonly SequenceTrack[]
}

/** A listener of a sequence's events: the event's name and payload, and the time it stands at. */
export type SequenceEventListener = (name: string, payload: unknown, time: number) => void

/**
 * A sequence and its player (Unreal's `ULevelSequencePlayer`): a head on the sequence's clock, which
 * the world under whose scene `root` hangs moves by its own frame's seconds — paused with it, on its
 * fixed step, before its clips — while it plays, and which writes every track at the head. Nothing
 * is evaluated while it is paused: a paused sequence leaves its objects to the page.
 */
export interface Sequence {
  /** The node under the world's scene whose frames move the head. */
  readonly root: Object3D
  /** The playback range's first second. */ readonly start: number
  /** The playback range's last second. */ readonly end: number
  /** The head, in seconds. */ readonly time: number
  /** Whether the head moves. */ readonly playing: boolean
  /** Whether it plays backwards. */ readonly reversed: boolean
  /** Its speed, above 0. */ playRate: number
  /** How many times it plays again after the first; −1 forever. */ loopCount: number
  /** Whether it pauses on its last frame rather than ending. */ pauseAtEnd: boolean
  /** Plays forwards from the head; from the start once it has ended. */ play(): void
  /** Plays backwards from the head; from the end once it is back at the start. */ playReverse(): void
  /** Stops the head where it is; the objects keep what it wrote. */ pause(): void
  /** Stops, every track's completion done, the head back at the start. */ stop(): void
  /** Puts the head at `time` and writes that frame, telling no event: a jump. */
  seek(time: number): void
  /** Moves the head to `time` as playing would, telling each event it passes, and writes that frame. */
  playTo(time: number): void
  /** Moves a playing head by `seconds` of its world and writes the frame: what the world's frame
   *  calls; a page leading its own loop calls it. True while it still plays. */
  update(seconds: number): boolean
  /** Hears each event the head passes. @returns What stops hearing them. */
  onEvent(listener: SequenceEventListener): () => void
  /** Hears the head reach its last end, paused there or ended. @returns What stops hearing it. */
  onFinished(listener: () => void): () => void
  /** Hears each lap, as the head goes round to play it again. @returns What stops hearing it. */
  onLoop(listener: () => void): () => void
  /** Stops it, lets every listener go and its animation tracks' actions leave their mixers. */
  dispose(): void
}
