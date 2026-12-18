import { solveCubic, unitRoot } from '../../../math/src/scalar/cubic.ts'
import { bezier, lerp } from '../../../math/src/scalar/reals.ts'
import { length2 } from '../../../math/src/vector/vector.ts'
import type { ExposureCurve, ExposureCurveKey } from './exposureCurve.ts'

/** How near to one another two keys are taken for one. */
const SMALL = 1e-8
/** `solveCubic`'s polynomial, `c[0] + c[1] x + c[2] x² + c[3] x³`, and the real roots it finds. */
const coefficients = new Float64Array(4),
  roots = new Float64Array(3)

/** The segment from `k1` to `k2` at `ev` when a tangent carries a weight: the handles set at their
 *  angle and weighted length, the Bezier's time solved for `ev`, its value read there. */
function weightedBetween(k1: ExposureCurveKey, k2: ExposureCurveKey, ev: number) {
  const third = 1 / 3
  const alpha = (ev - k1.ev) / (k2.ev - k1.ev)
  const x = k2.ev - k1.ev
  const leaveAngle = Math.atan(k1.leaveTangent)
  const leaveWeight =
    k1.weightMode === 'none' || k1.weightMode === 'arrive'
      ? length2(x, k1.leaveTangent * x) * third
      : k1.leaveWeight
  const handle1 = [
    Math.cos(leaveAngle) * leaveWeight + k1.ev,
    Math.sin(leaveAngle) * leaveWeight + k1.compensation,
  ]
  const arriveAngle = Math.atan(k2.arriveTangent)
  const arriveWeight =
    k2.weightMode === 'none' || k2.weightMode === 'leave'
      ? length2(x, k2.arriveTangent * x) * third
      : k2.arriveWeight
  const handle2 = [
    -Math.cos(arriveAngle) * arriveWeight + k2.ev,
    -Math.sin(arriveAngle) * arriveWeight + k2.compensation,
  ]
  // The Bezier of the times, 0, n1, n2, 1, in the power basis (t³ t² t 1).
  const n1 = (handle1[0] - k1.ev) / x
  const n2 = (handle2[0] - k1.ev) / x
  const e = n1
  const f = n2 - n1
  const g = 1 - n2
  const h = f - e
  coefficients[0] = -alpha
  coefficients[1] = 3 * e
  coefficients[2] = 3 * h
  coefficients[3] = g - f - h
  const at = unitRoot(roots, solveCubic(coefficients, roots))
  return bezier(k1.compensation, handle1[1], handle2[1], k2.compensation, at)
}

/** The segment from `k1` to `k2` at `ev`, by `k1`'s interpolation. */
function between(k1: ExposureCurveKey, k2: ExposureCurveKey, ev: number) {
  const span = k2.ev - k1.ev
  if (!(span > 0)) return k1.compensation
  if (k1.interpolation === 'constant') return ev < k2.ev ? k1.compensation : k2.compensation
  const alpha = (ev - k1.ev) / span
  if (k1.interpolation === 'linear') return lerp(k1.compensation, k2.compensation, alpha)
  const leaves = k1.weightMode === 'none' || k1.weightMode === 'arrive'
  const arrives = k2.weightMode === 'none' || k2.weightMode === 'leave'
  if (leaves && arrives) {
    const third = 1 / 3
    return bezier(
      k1.compensation,
      k1.compensation + k1.leaveTangent * span * third,
      k2.compensation - k2.arriveTangent * span * third,
      k2.compensation,
      alpha,
    )
  }
  return weightedBetween(k1, k2, ev)
}

/** `ev` brought into the keys' span by an extrapolation that repeats the curve, and the value the
 *  repeat adds: the cycle of time, with its offset or its flip. */
function remapEv(curve: NonNullable<ExposureCurve>, ev: number) {
  const { keys } = curve
  const first = keys[0]
  const last = keys[keys.length - 1]
  const before = ev <= first.ev
  if (keys.length < 2 || (!before && ev < last.ev)) return { ev, offset: 0 }
  const extrapolation = before ? curve.before : curve.after
  if (extrapolation === 'linear' || extrapolation === 'constant') return { ev, offset: 0 }
  const duration = last.ev - first.ev
  let at = ev
  let count = 0
  if (at > last.ev) {
    count = Math.floor((last.ev - at) / duration)
    at += duration * count
  } else if (at < first.ev) {
    count = Math.floor((at - first.ev) / duration)
    at -= duration * count
  }
  if (at === last.ev && ev < first.ev) at = first.ev
  if (at === first.ev && ev > last.ev) at = last.ev
  count = Math.abs(count)
  let offset = 0
  if (extrapolation === 'cycleWithOffset')
    offset =
      (before ? first.compensation - last.compensation : last.compensation - first.compensation) *
      count
  else if (extrapolation === 'oscillate' && count % 2 === 1) at = first.ev + (last.ev - at)
  return { ev: at, offset }
}

/** The line through the key `from` and the key `toward` at `at`; the key's value where they sit
 *  within `SMALL` of one another. */
function lineFrom(from: ExposureCurveKey, toward: ExposureCurveKey, at: number) {
  const dt = toward.ev - from.ev
  return Math.abs(dt) <= SMALL
    ? from.compensation
    : ((toward.compensation - from.compensation) / dt) * (at - from.ev) + from.compensation
}

/**
 * The compensation in stops `curve` gives at `ev`: the EV100
 * repeated into the keys' span by a cycling extrapolation; before the first key and after the last,
 * the end value, or the line of the first or last segment; between two keys, by the first one's
 * interpolation. 0 for none.
 */
export function exposureCurveAt(curve: ExposureCurve, ev: number) {
  if (curve === null || curve.keys.length === 0) return 0
  const { keys } = curve
  const last = keys.length - 1
  const remapped = remapEv(curve, ev)
  const at = remapped.ev
  let value: number
  if (last === 0 || at < keys[0].ev) {
    value =
      curve.before === 'linear' && last > 0 ? lineFrom(keys[0], keys[1], at) : keys[0].compensation
  } else if (at <= keys[last].ev) {
    let upper = 1
    while (upper < last && at >= keys[upper].ev) upper++
    value = between(keys[upper - 1], keys[upper], at)
  } else
    value =
      curve.after === 'linear' ? lineFrom(keys[last], keys[last - 1], at) : keys[last].compensation
  return value + remapped.offset
}
