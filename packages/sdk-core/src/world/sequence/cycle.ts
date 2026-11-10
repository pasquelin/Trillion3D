// Where a time lands among a channel's keys, shared by the channels of numbers and of steps: when
// the channel repeats, a time outside them brought back among them (Unreal's `CycleTime` and
// `FCycleParams::Oscillate`, `MovieSceneCurveChannelImpl.cpp`, `MovieSceneChannel.h`); then the key
// it stands at, found from the one the last read stood at.
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { lastAtMost } from '../../../../math/src/scalar/search.ts'
import { AT, registers, TIME } from './registers.ts'

/**
 * Where `registers[TIME]` lands among keys at `times`, into `out`: the time among them, the lap
 * it is in (negative before the first key), and 1 when an oscillation runs that lap backwards.
 * Whole laps of the keys' span are taken off (added before the first key), then, for an
 * oscillation, an odd lap mirrored. Keys all at one time land on it; rounding never leaves the
 * keys' range.
 */
export function cycleTime(times: Float64Array, oscillate: boolean, out: Float64Array) {
  const first = times[0],
    last = times[times.length - 1],
    span = last - first,
    time = registers[TIME]
  let at = time,
    lap = 0
  if (span === 0) at = last
  else if (time < first) {
    const laps = Math.floor((last - time) / span)
    lap = -laps
    at = time + span * laps
  } else if (time > last) {
    lap = Math.floor((time - first) / span)
    at = time - span * lap
  }
  let mirror = 0
  if (oscillate && Math.abs(lap) % 2 === 1) {
    mirror = 1
    at = first + (last - at)
  }
  out[0] = clamp(at, first, last)
  out[1] = lap
  out[2] = mirror
}

/** The key at or before `registers[AT]` among `times` — `cursor[slot]`, the next, or found again:
 *  playing reads one segment after another, a jump searches. The key is kept in `cursor[slot]`. */
export function keyAt(times: Float64Array, cursor: Int32Array, slot: number) {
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
