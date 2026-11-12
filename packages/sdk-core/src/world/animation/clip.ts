// What a clip is: the data a mixer plays, the slot a track's samples are written into, and where
// a clip stands at a time. It imports nothing of the mixer's — `sample.ts`, `wind.ts` and
// `mixerHold.ts` read from here, and none of them needs the module that plays a clip.
import { CLIP_AT, handed } from './handOver.ts'

/** What a track animates: a number, a vector, a rotation, a colour, or a list of numbers — a
 *  mesh's morph weights, `node.morphTargetInfluences`. */
export type TrackKind = 'number' | 'vector' | 'quaternion' | 'color' | 'weights'

/** Values sampled at times: `values` holds `values.length / times.length` numbers per key. */
export interface Track {
  /** What it animates: `node.field`. */ readonly name: string
  /** What kind of value it holds. */ readonly kind: TrackKind
  /** When each key happens, in seconds. */ readonly times: Float32Array
  /** The value at each key, one after the other. */ readonly values: Float32Array
  /** How it goes from one key to the next: a straight line (the default), the earlier key held,
   *  or glTF's cubic spline, whose keys hold an in-tangent, the value and an out-tangent. */
  readonly interpolation?: 'linear' | 'step' | 'cubic'
}
/** A named instant of a clip: an event its actions tell (`Action.onEvent`, Unreal's notify), or a
 *  sync marker its blends line up on (a foot down: Unreal's sync marker). */
export interface ClipMoment {
  /** When it happens, in seconds of the clip. */ readonly time: number
  /** Its name. */ readonly name: string
}

/** An event of a clip, Unreal's `FAnimNotifyEvent`: a named instant its actions tell
 *  (`Action.onEvent`, a notify), or, with a `duration`, a window from its time (a notify state),
 *  opened as a move of the clock overlaps it and closed once one leaves the clock outside it
 *  (`Action.onEventEnd`); one past the clip's end stands at that end, as the compiler moves it. A
 *  glTF file carries them in its animation's `extras.events`, read by the compiler and written by
 *  `scene.exportGlb` (docs/compiler/clip-events.md). */
export interface ClipEvent extends ClipMoment {
  /** How long the window lasts, in seconds, above 0 (Unreal's notify state `Duration`); none for
   *  an instant. */
  readonly duration?: number
}

/** A window of a clip (a notify state): an event that lasts, its `duration` above 0
 *  (`isWindow`). */
export type ClipWindow = ClipEvent & { readonly duration: number }

/** Whether `event` is a window (a notify state): it lasts, its `duration` above 0. The one reading
 *  of an event's shape, beside it: the walk's (`actionEvents.ts`) and the glTF export's. */
export const isWindow = (event: ClipEvent): event is ClipWindow => (event.duration ?? 0) > 0

/** A named animation: tracks played together. */ export interface Clip {
  /** The clip's name. */ readonly name: string
  /** How long the clip lasts, in seconds. */ readonly duration: number
  /** The tracks it plays. */ readonly tracks: Track[]
  /** Its events, by time (`ClipEvent`): an action tells each one it passes (`Action.onEvent`), and
   *  each window's close (`Action.onEventEnd`). */
  readonly events?: readonly ClipEvent[]
  /** Its sync markers, by time: the clips of a blend line up on the names they share, the left
   *  foot of a walk on the left foot of a run (`animation.graph`). */
  readonly markers?: readonly ClipMoment[]
}

/** A track bound to what it writes: its owner and field, its last key, one sample's numbers. */
export type TrackBinding = {
  /** The object the track writes into. */ owner: Record<string, unknown>
  /** The field of `owner` it writes. */ field: string
  /** The key the last sample stood at. */ key: number
  /** The numbers of one sample. */ value: Float64Array
  /** Its clip's reference pose, the first key: what an additive action is measured from. */
  reference?: Float64Array
  /** The rotation's arc between key `arcKey` and the next (`slerpArc`): kept while the samples
   *  stay between those two keys, a clip's keys never rewritten. */
  arc?: Float64Array
  /** The key the arc starts at. */ arcKey?: number
}

/** The numbers one key of `tr` gives a sample: its values per key, a cubic spline's in-tangent and
 *  out-tangent not counted. */
export function trackWidth(tr: Track) {
  return tr.values.length / tr.times.length / (tr.interpolation === 'cubic' ? 3 : 1)
}

/** Turns `handed[CLIP_AT]`, seconds of an action's time, into where in `clip` an action of loop
 *  mode `loop` stands then, in place (`handOver.ts`): held at the end, wrapped round (`wrap`'s
 *  `((t % n) + n) % n`), or played back and forth — what an update's samples read (`sampleAt`) and
 *  `Action.clipTime` answers (`clockOf`). */
export function placeInClip(clip: Clip, loop: 'once' | 'repeat' | 'pingpong') {
  const time = handed[CLIP_AT],
    d = clip.duration || 1
  if (loop === 'once') handed[CLIP_AT] = Math.min(time, d)
  else if (loop === 'repeat') handed[CLIP_AT] = ((time % d) + d) % d
  else {
    const lap = 2 * d,
      phase = ((time % lap) + lap) % lap
    handed[CLIP_AT] = phase > d ? lap - phase : phase
  }
}
