import { clamp } from '../../../../math/src/scalar/reals.ts'
import { KINDA_SMALL } from './armRotation.ts'

/** Unreal's `VInterpTo` snaps a gap under `UE_KINDA_SMALL_NUMBER` squared centimetres: 0.1 mm, in
 *  square metres. */
const SNAP_SQUARED = KINDA_SMALL * 1e-4

const gap = new Float64Array(3),
  step = new Float64Array(3),
  lerped = new Float64Array(3)

/** `current` brought toward `target` as `FMath::VInterpTo` does, written into `current`: the target
 *  at once with no speed or under 0.1 mm away, else `speed × delta` of the way, at most all of it. */
function vectorInterpTo(
  current: Float64Array,
  target: ArrayLike<number>,
  delta: number,
  speed: number,
) {
  for (let k = 0; k < 3; k++) gap[k] = target[k] - current[k]
  if (speed <= 0 || gap[0] * gap[0] + gap[1] * gap[1] + gap[2] * gap[2] < SNAP_SQUARED) {
    for (let k = 0; k < 3; k++) current[k] = target[k]
    return
  }
  const share = clamp(delta * speed, 0, 1)
  for (let k = 0; k < 3; k++) current[k] += gap[k] * share
}

/**
 * The arm's location lag (`UpdateDesiredArmLocation`, `bDoLocationLag`): `previous`, the origin the
 * arm stood at last, brought toward `origin` over `delta` seconds at `speed`, written into
 * `previous`. Past `maxStep` seconds with `substep`, the way is cut in steps of `maxStep` at most,
 * each toward a target moving on the straight line from `previous` to `origin`; otherwise one
 * `VInterpTo` over the whole `delta`. Then, with `maxDistance` above 0, it is held that close to
 * `origin`. Returns whether it was held so.
 */
export function lagLocation(
  previous: Float64Array,
  origin: ArrayLike<number>,
  delta: number,
  speed: number,
  substep: boolean,
  maxStep: number,
  maxDistance: number,
) {
  if (substep && delta > maxStep && speed > 0) {
    for (let k = 0; k < 3; k++) {
      step[k] = (origin[k] - previous[k]) * (1 / delta)
      lerped[k] = previous[k]
    }
    for (let left = delta; left > KINDA_SMALL;) {
      const amount = Math.min(maxStep, left)
      for (let k = 0; k < 3; k++) lerped[k] += step[k] * amount
      left -= amount
      vectorInterpTo(previous, lerped, amount, speed)
    }
  } else vectorInterpTo(previous, origin, delta, speed)
  if (!(maxDistance > 0)) return false
  for (let k = 0; k < 3; k++) gap[k] = previous[k] - origin[k]
  const squared = gap[0] * gap[0] + gap[1] * gap[1] + gap[2] * gap[2]
  if (squared <= maxDistance * maxDistance) return false
  // `FVector::GetClampedToMaxSize`: the gap scaled down to the most it may be.
  const scale = maxDistance / Math.sqrt(squared)
  for (let k = 0; k < 3; k++) previous[k] = origin[k] + gap[k] * scale
  return true
}
