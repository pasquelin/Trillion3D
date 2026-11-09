// A channel of numbers as it is evaluated (`curveChannel.ts`, `weightedCubic.ts`), and the ranks
// its names compile to (`keys.ts`).

/** The extrapolations by rank (`EXTRAPOLATIONS`). */
export const CYCLE_WITH_OFFSET = 1,
  OSCILLATE = 2,
  EXTRAPOLATE_LINEAR = 3,
  HOLD = 4,
  NO_VALUE = 5
/** The weight mode's bits (`KEY_WEIGHT_MODES`): the arriving tangent weighed, the leaving one. */
export const ARRIVE_WEIGHED = 1,
  LEAVE_WEIGHED = 2

/** A channel of numbers as it is evaluated: one entry per key in time order, each a time, a value,
 *  its tangents and their weights, its interpolation and its weight mode by rank. */
export interface CurveChannel {
  readonly times: Float64Array
  readonly values: Float64Array
  readonly arrive: Float64Array
  readonly leave: Float64Array
  readonly arriveWeight: Float64Array
  readonly leaveWeight: Float64Array
  readonly interp: Uint8Array
  readonly modes: Uint8Array
  readonly weights: Uint8Array
  /** Before the first key and after the last, by rank (`EXTRAPOLATIONS`). */
  readonly pre: number
  readonly post: number
  /** Whether a channel with no key gives `fallback`. */
  readonly defaulted: boolean
  /** The value with no key, where `defaulted`. */
  readonly fallback: number
}
