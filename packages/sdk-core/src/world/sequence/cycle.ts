// Where a time outside a channel's keys lands among them when the channel repeats: Unreal's
// `CycleTime` and `FCycleParams::Oscillate` (`MovieSceneCurveChannelImpl.cpp`,
// `MovieSceneChannel.h`), shared by the channels of numbers and of steps.
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { registers, TIME } from './registers.ts'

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
