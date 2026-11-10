// The keys a sequence's channels hold, as a page writes them: Unreal's `FMovieSceneDoubleValue`
// and its tangent data, its bool and byte channels' keys, and the names their modes take. Each
// list of names is the table the channels compile from (`curveChannel.ts`, `stepChannel.ts`) and
// the schema the editor reads (`../../llm/sequenceSchema.ts`) publishes: one list, never two.
import { EngineError } from '../../contracts/cache.ts'

/** How a key goes on to the next: a straight line, the key held, or a cubic curve its tangents
 *  shape — Unreal's `RCIM_Linear`, `RCIM_Constant` and `RCIM_Cubic`, by their rank. */
export const KEY_INTERPOLATIONS = ['linear', 'constant', 'cubic'] as const
/** A key's interpolation (`KEY_INTERPOLATIONS`). */
export type KeyInterpolation = (typeof KEY_INTERPOLATIONS)[number]

/** How a cubic key's tangents are set: from its neighbours, flattened with no overshoot
 *  (`'auto'`, Unreal's default `RCTM_Auto`), given, the two equal (`'user'`), given apart
 *  (`'break'`), or from its neighbours' own handles (`'smartAuto'`) — Unreal's
 *  `ERichCurveTangentMode` but its hidden `RCTM_None`. A linear key's tangents are its slopes. */
export const KEY_TANGENT_MODES = ['auto', 'user', 'break', 'smartAuto'] as const
/** A key's tangent mode (`KEY_TANGENT_MODES`). */
export type KeyTangentMode = (typeof KEY_TANGENT_MODES)[number]

/** Which of a key's tangents carry a weight of their own, the length of their handle: none, the
 *  arriving one, the leaving one, or both — Unreal's `ERichCurveTangentWeightMode`, by rank, its bit
 *  1 the arriving tangent and bit 2 the leaving one. A tangent with none is a third of the segment. */
export const KEY_WEIGHT_MODES = ['none', 'arrive', 'leave', 'both'] as const
/** A key's weight mode (`KEY_WEIGHT_MODES`). */
export type KeyWeightMode = (typeof KEY_WEIGHT_MODES)[number]

/** What a channel gives before its first key and after its last: its keys again, again shifted by
 *  their rise each lap, again mirrored every other lap, the line through its end, its end held, or
 *  nothing — Unreal's `ERichCurveExtrapolation`, by rank. */
export const EXTRAPOLATIONS = [
  'cycle',
  'cycleWithOffset',
  'oscillate',
  'linear',
  'constant',
  'none',
] as const
/** A channel's extrapolation (`EXTRAPOLATIONS`). */
export type Extrapolation = (typeof EXTRAPOLATIONS)[number]

/** One key of a curve: a number at a time, and how the curve leaves it — Unreal's
 *  `FMovieSceneDoubleValue`, its time in seconds and its tangents in units per second. */
export interface CurveKey {
  /** When, in seconds of the sequence. */
  time: number
  /** The value there. */
  value: number
  /** How the curve goes from here to the next key; `'cubic'` by default, as Unreal's. */
  interpolation?: KeyInterpolation
  /** How a cubic key's tangents are set; `'auto'` by default, as Unreal's. */
  tangentMode?: KeyTangentMode
  /** The slope arriving at the key, in units per second; 0 by default. An auto key's is computed. */
  arriveTangent?: number
  /** The slope leaving the key, in units per second; 0 by default. An auto key's is computed. */
  leaveTangent?: number
  /** Which tangents carry their own weight; `'none'` by default. */
  weightMode?: KeyWeightMode
  /** The arriving handle's length, in the plane of seconds and units, where `weightMode` weighs it. */
  arriveWeight?: number
  /** The leaving handle's length, in the plane of seconds and units, where `weightMode` weighs it. */
  leaveWeight?: number
}

/** A channel of numbers: keys, and what it gives outside them — Unreal's
 *  `FMovieSceneDoubleChannel`. */
export interface CurveSpec {
  /** Its keys, in any order: they are sorted by time, two at one time kept in their order. */
  keys: readonly CurveKey[]
  /** Before the first key; `'constant'` by default, as Unreal's. */
  preInfinity?: Extrapolation
  /** After the last key; `'constant'` by default, as Unreal's. */
  postInfinity?: Extrapolation
  /** The value of a channel with no key; omitted, such a channel writes nothing. */
  defaultValue?: number
}

/** One key of a channel of steps: a value held from its time to the next key's. */
export interface StepKey<T> {
  /** When, in seconds of the sequence. */
  time: number
  /** The value held from here. */
  value: T
}

/** A channel of steps — a boolean (`visible`, `castShadow`) or one value of a list (an enum) —,
 *  held from key to key: Unreal's `FMovieSceneBoolChannel` and `FMovieSceneByteChannel`. A cycle
 *  with offset cycles; a linear extrapolation holds the end, as Unreal's. */
export interface StepSpec<T> {
  /** Its keys, in any order: they are sorted by time, two at one time kept in their order. */
  keys: readonly StepKey<T>[]
  /** Before the first key; `'constant'` by default. */
  preInfinity?: Extrapolation
  /** After the last key; `'constant'` by default. */
  postInfinity?: Extrapolation
  /** The value of a channel with no key; omitted, such a channel writes nothing. */
  defaultValue?: T
}

/** A refusal of a sequence the engine cannot play, naming what is wrong (`INVALID_SEQUENCE`). */
export const invalidSequence = (what: string, details: Record<string, unknown> = {}) =>
  new EngineError('INVALID_SEQUENCE', `Sequence: ${what}`, details)

/** The rank of `name` in `names`, `fallback`'s when it is omitted; a name not in it is refused. */
export function rankOf<N extends string>(
  names: readonly N[],
  name: N | undefined,
  fallback: N,
  what: string,
): number {
  const rank = names.indexOf(name ?? fallback)
  if (rank < 0) throw invalidSequence(`${what} "${String(name)}" is none of ${names.join(', ')}`)
  return rank
}

/** `value`, refused unless it is a finite number. */
export function finite(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw invalidSequence(`${what} must be a finite number, not ${String(value)}`)
  return value
}

/** `list` — a sequence's tracks, a channel's keys, a track's sections —, refused unless it is an
 *  array: `missing` says who needs it. */
export function listed<T>(list: readonly T[] | undefined, missing: string): readonly T[] {
  if (!Array.isArray(list)) throw invalidSequence(missing)
  return list
}

/** The keys' order by time, stable: two keys at one time keep their order. */
export function timeOrder(keys: readonly { time: number }[]): number[] {
  const order = keys.map((_, at) => at)
  return order.sort((a, b) => keys[a].time - keys[b].time || a - b)
}
