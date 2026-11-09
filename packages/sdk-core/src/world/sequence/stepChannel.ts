// A channel of steps compiled for evaluation — a boolean or one value of a list, held from key to
// key — and the key that holds at a time: Unreal's `FMovieSceneBoolChannel::Evaluate` and
// `FMovieSceneByteChannel::Evaluate`, their laps found as a curve's are (`cycle.ts`), the time read
// from `registers[TIME]`.
import { lastAtMost } from '../../../../math/src/scalar/search.ts'
import { EXTRAPOLATE_LINEAR, NO_VALUE, OSCILLATE } from './curveData.ts'
import { cycleTime } from './cycle.ts'
import {
  EXTRAPOLATIONS,
  finite,
  invalidSequence,
  rankOf,
  timeOrder,
  type StepSpec,
} from './keys.ts'
import { registers, TIME } from './registers.ts'

/** Where `cycleTime` writes. */
const lap = new Float64Array(3)

/** A channel of steps as it is evaluated: its key times in order and their values, the default of
 *  a channel with no key after them. */
export interface StepChannel<T> {
  readonly times: Float64Array
  /** One per key, then the default where there is one and no key. */
  readonly values: readonly T[]
  readonly pre: number
  readonly post: number
}

/** `spec` compiled, its keys sorted and checked; `valid` refuses a value the property cannot take. */
export function compileSteps<T>(
  spec: StepSpec<T>,
  what: string,
  valid: (value: T) => boolean,
): StepChannel<T> {
  const order = timeOrder(spec.keys)
  const values = order.map((from) => spec.keys[from].value)
  if (!order.length && spec.defaultValue !== undefined) values.push(spec.defaultValue)
  for (const value of values)
    if (!valid(value)) throw invalidSequence(`${what} cannot hold ${String(value)}`)
  return {
    times: Float64Array.from(order, (from) => finite(spec.keys[from].time, `${what}'s key time`)),
    values,
    pre: rankOf(EXTRAPOLATIONS, spec.preInfinity, 'constant', `${what}'s preInfinity`),
    post: rankOf(EXTRAPOLATIONS, spec.postInfinity, 'constant', `${what}'s postInfinity`),
  }
}

/**
 * The rank in `values` of the key that holds at `registers[TIME]`, −1 where the channel gives none;
 * the default's (0) with no key. Before the first key and after the last: its end held (a constant
 * or linear extrapolation), nothing (`'none'`), or the keys again, an oscillation's odd laps run
 * backwards. `cursor[slot]` keeps the key last found.
 */
export function stepAt<T>(c: StepChannel<T>, cursor: Int32Array, slot: number) {
  const times = c.times,
    n = times.length,
    time = registers[TIME]
  if (n === 0) return c.values.length ? 0 : -1
  let at = time
  if (time < times[0] || time > times[n - 1]) {
    const before = time < times[0],
      mode = before ? c.pre : c.post
    if (mode === NO_VALUE) return -1
    if (mode >= EXTRAPOLATE_LINEAR) return before ? 0 : n - 1
    cycleTime(times, mode === OSCILLATE, lap)
    at = lap[0]
  }
  const hint = cursor[slot]
  const i =
    hint < n && times[hint] <= at && (hint + 1 >= n || at < times[hint + 1])
      ? hint
      : lastAtMost(times, at)
  cursor[slot] = i
  return i
}
