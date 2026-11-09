// A curve on its own, as a sequence's number track evaluates it: what an editor draws and keys
// without evaluating anything itself — its value at any time, and its keys with the tangents the
// channel computed for its auto keys (`autoTangents.ts`).
import { compileCurve, curveValue } from './curveChannel.ts'
import { registers, TIME, VALUE } from './registers.ts'
import {
  KEY_INTERPOLATIONS,
  KEY_TANGENT_MODES,
  KEY_WEIGHT_MODES,
  type CurveKey,
  type CurveSpec,
} from './keys.ts'

/** A curve made from its keys (`animation.curve`): Unreal's `FMovieSceneDoubleChannel` evaluated. */
export interface SequenceCurve {
  /** Its keys in time order, every field set, the tangents of its auto keys as computed. */
  readonly keys: readonly Readonly<Required<CurveKey>>[]
  /** Its value at `time`, in seconds; `null` where it gives none (an extrapolation of `'none'`, no
   *  key and no default). */
  evaluate(time: number): number | null
}

/** `spec` as a curve; its keys refused as a sequence's are (`INVALID_SEQUENCE`). */
export function createCurve(spec: CurveSpec): SequenceCurve {
  const channel = compileCurve(spec)
  const cursor = new Int32Array(1)
  const keys = Array.from(channel.times, (time, i) =>
    Object.freeze({
      time,
      value: channel.values[i],
      interpolation: KEY_INTERPOLATIONS[channel.interp[i]],
      tangentMode: KEY_TANGENT_MODES[channel.modes[i]],
      arriveTangent: channel.arrive[i],
      leaveTangent: channel.leave[i],
      weightMode: KEY_WEIGHT_MODES[channel.weights[i]],
      arriveWeight: channel.arriveWeight[i],
      leaveWeight: channel.leaveWeight[i],
    }),
  )
  return {
    keys: Object.freeze(keys),
    evaluate(time) {
      registers[TIME] = time
      return curveValue(channel, cursor, 0) ? registers[VALUE] : null
    },
  }
}
