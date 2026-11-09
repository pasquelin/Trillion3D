// A channel of numbers compiled for evaluation, and its value at a time: Unreal's
// `TMovieSceneCurveChannelImpl::GetInterpolationForTime` (`MovieSceneCurveChannelImpl.cpp`) — the
// extrapolation outside the keys, the laps of a cycle, then the segment's interpolation: held,
// a line, a cubic Bezier from the tangents, or a weighted cubic (`weightedCubic.ts`). Times in
// seconds and tangents in units per second where Unreal counts ticks; the curve is the same. The
// time is read from, and the value written into, the registers (`registers.ts`).
import { bezier } from '../../../../math/src/scalar/reals.ts'
import { lastAtMost } from '../../../../math/src/scalar/search.ts'
import { CONSTANT, CUBIC, LINEAR, settleTangents } from './autoTangents.ts'
import {
  ARRIVE_WEIGHED,
  CYCLE_WITH_OFFSET,
  EXTRAPOLATE_LINEAR,
  HOLD,
  LEAVE_WEIGHED,
  NO_VALUE,
  OSCILLATE,
  type CurveChannel,
} from './curveData.ts'
import { cycleTime } from './cycle.ts'
import {
  EXTRAPOLATIONS,
  KEY_INTERPOLATIONS,
  KEY_TANGENT_MODES,
  KEY_WEIGHT_MODES,
  finite,
  rankOf,
  timeOrder,
  type CurveSpec,
} from './keys.ts'
import { AT, registers, SHARE, TIME, VALUE } from './registers.ts'
import { weightedSegment } from './weightedCubic.ts'

const ONE_THIRD = 1 / 3
/** Where `cycleTime` writes: the time among the keys, the lap, the mirror. */
const lap = new Float64Array(3)

/** `spec` compiled: its keys sorted, each checked, the computed tangents set (`autoTangents.ts`). */
export function compileCurve(spec: CurveSpec, what = 'a curve'): CurveChannel {
  const order = timeOrder(spec.keys),
    n = order.length
  const channel: CurveChannel = {
    times: new Float64Array(n),
    values: new Float64Array(n),
    arrive: new Float64Array(n),
    leave: new Float64Array(n),
    arriveWeight: new Float64Array(n),
    leaveWeight: new Float64Array(n),
    interp: new Uint8Array(n),
    modes: new Uint8Array(n),
    weights: new Uint8Array(n),
    pre: rankOf(EXTRAPOLATIONS, spec.preInfinity, 'constant', `${what}'s preInfinity`),
    post: rankOf(EXTRAPOLATIONS, spec.postInfinity, 'constant', `${what}'s postInfinity`),
    defaulted: spec.defaultValue !== undefined,
    fallback: spec.defaultValue === undefined ? 0 : finite(spec.defaultValue, `${what}'s default`),
  }
  order.forEach((from, i) => {
    const key = spec.keys[from],
      named = `${what}'s key ${from}`
    channel.times[i] = finite(key.time, `${named} time`)
    channel.values[i] = finite(key.value, `${named} value`)
    channel.arrive[i] = finite(key.arriveTangent ?? 0, `${named} arriveTangent`)
    channel.leave[i] = finite(key.leaveTangent ?? 0, `${named} leaveTangent`)
    channel.arriveWeight[i] = finite(key.arriveWeight ?? 0, `${named} arriveWeight`)
    channel.leaveWeight[i] = finite(key.leaveWeight ?? 0, `${named} leaveWeight`)
    channel.interp[i] = rankOf(
      KEY_INTERPOLATIONS,
      key.interpolation,
      'cubic',
      `${named} interpolation`,
    )
    channel.modes[i] = rankOf(KEY_TANGENT_MODES, key.tangentMode, 'auto', `${named} tangentMode`)
    channel.weights[i] = rankOf(KEY_WEIGHT_MODES, key.weightMode, 'none', `${named} weightMode`)
  })
  settleTangents(channel)
  return channel
}

/** The segment from key `i` to the next at the time among the keys (`registers[AT]`), into
 *  `registers[VALUE]`; `mirror` for an oscillation's backward lap, which holds a constant segment
 *  at its later key as Unreal's does. */
function segmentValue(c: CurveChannel, i: number, mirror: boolean) {
  const j = i + 1,
    from = c.times[i],
    span = c.times[j] - from,
    v1 = c.values[i],
    v2 = c.values[j]
  let mode = c.interp[i]
  // `Sequencer.LinearCubicInterpolation` 1: a linear key before a cubic one is a cubic segment.
  if (mode === LINEAR && c.interp[j] === CUBIC) mode = CUBIC
  const t1 = c.leave[i],
    t2 = c.arrive[j]
  if (mode === CONSTANT) registers[VALUE] = mirror ? v2 : v1
  else if (mode === LINEAR) {
    const rise = v2 - v1
    registers[VALUE] = rise === 0 ? v1 : (rise / span) * (registers[AT] - from) + v1
  } else if (v1 === v2 && t1 === 0 && t2 === 0 && c.leaveWeight[i] === 0 && c.arriveWeight[j] === 0)
    registers[VALUE] = v1
  else {
    const share = (registers[AT] - from) / span
    registers[SHARE] = share
    if ((c.weights[i] & LEAVE_WEIGHED) !== 0 || (c.weights[j] & ARRIVE_WEIGHED) !== 0)
      weightedSegment(c, i)
    else
      registers[VALUE] = bezier(
        v1,
        v1 + t1 * span * ONE_THIRD,
        v2 - t2 * span * ONE_THIRD,
        v2,
        share,
      )
  }
}

/** The line or the held end a channel gives past its key `end` (its first or its last), `toward`
 *  the key next to it, by `mode`, at `registers[TIME]`, into `registers[VALUE]`. */
function extended(c: CurveChannel, mode: number, end: number, toward: number) {
  const value = c.values[end]
  let slope: number
  if (mode === HOLD || c.interp[end] === CONSTANT) slope = 0
  else if (c.interp[end] === CUBIC) slope = end === 0 ? c.arrive[end] : c.leave[end]
  else {
    const span = c.times[toward] - c.times[end]
    slope = span === 0 ? 0 : (c.values[toward] - value) / span
  }
  registers[VALUE] = slope === 0 ? value : slope * (registers[TIME] - c.times[end]) + value
}

/** The key at or before `registers[AT]` — `cursor[slot]`, the next, or found again: playing reads
 *  one segment after another, a jump searches. The key is kept in `cursor[slot]`. */
function segmentOf(times: Float64Array, cursor: Int32Array, slot: number) {
  const n = times.length,
    at = registers[AT],
    hint = cursor[slot]
  let i: number
  if (hint < n && times[hint] <= at && (hint + 1 >= n || at < times[hint + 1])) i = hint
  else if (hint + 1 < n && times[hint + 1] <= at && (hint + 2 >= n || at < times[hint + 2]))
    i = hint + 1
  else i = lastAtMost(times, at)
  cursor[slot] = i
  return i
}

/**
 * The channel's value at `registers[TIME]` into `registers[VALUE]`; false where it gives none.
 * `cursor[slot]` holds the key the last read stood at and is moved to this one. Inside the keys,
 * the segment's value; outside, the extrapolation: a line or a held end, nothing, or the keys again
 * a lap away — shifted by their rise each lap (`cycleWithOffset`), or run backwards every other
 * lap (`oscillate`).
 */
export function curveValue(c: CurveChannel, cursor: Int32Array, slot: number) {
  const times = c.times,
    n = times.length,
    time = registers[TIME]
  if (n < 2) {
    registers[VALUE] = n === 1 ? c.values[0] : c.fallback
    return n === 1 || c.defaulted
  }
  let offset = 0,
    mirror = false
  registers[AT] = time
  if (time < times[0] || time > times[n - 1]) {
    const before = time < times[0],
      mode = before ? c.pre : c.post
    if (mode === NO_VALUE) return false
    if (mode >= EXTRAPOLATE_LINEAR) {
      if (before) extended(c, mode, 0, 1)
      else extended(c, mode, n - 1, n - 2)
      return true
    }
    cycleTime(times, mode === OSCILLATE, lap)
    registers[AT] = lap[0]
    mirror = lap[2] === 1
    if (mode === CYCLE_WITH_OFFSET) offset = (c.values[n - 1] - c.values[0]) * lap[1]
  }
  const i = segmentOf(times, cursor, slot)
  if (i === n - 1) registers[VALUE] = c.values[i]
  else segmentValue(c, i, mirror)
  registers[VALUE] += offset
  return true
}
