// The tangents a channel's keys compute rather than hold: Unreal's `AutoSetTangents` and
// `CalcSmartTangent` (`MovieSceneCurveChannelImpl.cpp`) as it runs by default
// (`Sequencer.AutoTangentNew` 2: flattened, with no overshoot) — an auto key's slope through its
// neighbours held under theirs, a smart auto key's from its neighbours' handles, a linear key's
// its two slopes. Run once, when a channel is compiled; its evaluation reads the slopes only.

/** A key's interpolation and tangent mode, by rank (`KEY_INTERPOLATIONS`, `KEY_TANGENT_MODES`). */
export const LINEAR = 0,
  CONSTANT = 1,
  CUBIC = 2
const AUTO = 0,
  SMART_AUTO = 3

/** Unreal's `KINDA_SMALL_NUMBER` floor of a time step, 1e-4 of its tick, at its 24 000 ticks a
 *  second: two keys at one time never divide by zero. */
const LEAST_STEP = 1e-4 / 24_000
/** Unreal's `IsNearlyZero` and `IsNearlyEqual` tolerances: its smart auto's, and its default. */
const SMART_TOLERANCE = 1e-3,
  NEARLY = 1e-8
/** How many times a smart auto key may send the walk back to its neighbour (Unreal's 10). */
const SMART_PASSES = 10

/** A channel's keys as `curveChannel.ts` compiles them: one entry per key, in time order. */
export interface TangentKeys {
  readonly times: Float64Array
  readonly values: Float64Array
  readonly arrive: Float64Array
  readonly leave: Float64Array
  readonly interp: Uint8Array
  readonly modes: Uint8Array
  readonly weights: Uint8Array
}

const step = (k: TangentKeys, from: number, to: number) =>
  Math.max(LEAST_STEP, k.times[to] - k.times[from])
const isAuto = (k: TangentKeys, i: number) =>
  k.interp[i] === CUBIC && (k.modes[i] === AUTO || k.modes[i] === SMART_AUTO)

/** Unreal's `signNoZero`: −1 above zero, 1 at or below — only ever compared with itself. */
const signNoZero = (x: number) => (0 < x ? -1 : 1)

/** Unreal's `ClampTangent`: flat where the slopes on either side disagree in sign or the tangent
 *  turns against them, else held between them. */
function clampTangent(tangent: number, previous: number, next: number) {
  if (signNoZero(previous) !== signNoZero(next) || signNoZero(tangent) !== signNoZero(next))
    return 0
  if (next >= 0) return Math.min(Math.min(tangent, next), previous)
  return Math.max(Math.max(tangent, next), previous)
}

/** An auto key's slope (mode 2): flat unless its value lies between its neighbours', else their
 *  slope across it held between the slopes on either side. */
function autoTangent(k: TangentKeys, i: number) {
  const before = k.values[i - 1],
    value = k.values[i],
    after = k.values[i + 1]
  if (!((value > before && value < after) || (value < before && value > after))) return 0
  // Unreal's `AutoCalcTangent` at no tension, `(P − prev) + (next − P)`, summed as it sums it.
  const tangent = (value - before + (after - value)) / step(k, i - 1, i + 1)
  const previous = (value - before) / ((2 / 3) * step(k, i - 1, i)),
    next = (after - value) / ((2 / 3) * step(k, i, i + 1))
  return clampTangent(tangent, previous, next)
}

/** A smart auto key's slope: through the ends of its neighbours' handles, held between the slopes
 *  to them; flat when the next key is an auto key at its value. */
function smartTangent(k: TangentKeys, i: number) {
  const value = k.values[i],
    toPrevious = step(k, i - 1, i),
    toNext = step(k, i, i + 1)
  const previousY = k.values[i - 1] + k.leave[i - 1] * (toPrevious / 3)
  const nextY = k.values[i + 1] - k.arrive[i + 1] * (toNext / 3)
  const tangent = (value - previousY + (nextY - value)) / ((2 / 3) * toPrevious + (2 / 3) * toNext)
  if (Math.abs(value - k.values[i + 1]) <= NEARLY && isAuto(k, i + 1)) return 0
  const previous = (value - previousY) / ((2 / 3) * toPrevious),
    next = (nextY - value) / ((2 / 3) * toNext)
  return clampTangent(tangent, previous, next)
}

/** The first and the last key: a linear one takes its segment's slope, an auto one lies flat. */
function settleEnds(k: TangentKeys) {
  const last = k.times.length - 1
  if (k.interp[0] === LINEAR) {
    k.weights[0] = 0
    k.leave[0] = (k.values[1] - k.values[0]) / step(k, 0, 1)
  } else if (isAuto(k, 0)) {
    k.arrive[0] = k.leave[0] = 0
    k.weights[0] = 0
  }
  if (k.interp[last] === LINEAR) {
    k.weights[last] = 0
    k.arrive[last] = (k.values[last] - k.values[last - 1]) / step(k, last - 1, last)
  } else if (isAuto(k, last)) {
    k.arrive[last] = k.leave[last] = 0
    k.weights[last] = 0
  }
}

/**
 * Sets the tangents of every key that computes them, as Unreal's `AutoSetTangents`: the ends
 * first, then each inner key in order. A smart auto key whose slope moved sends the walk back to
 * the key before it, at most `SMART_PASSES` times in a row, its neighbour's handle having changed.
 */
export function settleTangents(k: TangentKeys) {
  if (k.times.length < 2) return
  settleEnds(k)
  let passes = 0
  for (let i = 1; i < k.times.length - 1; i++) {
    const key = i
    if (isAuto(k, key)) {
      let tangent: number
      if (k.modes[key] === SMART_AUTO) {
        tangent = smartTangent(k, key)
        const held = k.arrive[key]
        const moved = Math.abs(held) > SMART_TOLERANCE && Math.abs(held - tangent) > SMART_TOLERANCE
        if (moved && passes < SMART_PASSES && key >= 2) {
          passes++
          i -= 2
        } else passes = 0
      } else tangent = autoTangent(k, key)
      k.arrive[key] = k.leave[key] = tangent
      k.weights[key] = 0
    } else if (k.interp[key] === LINEAR) {
      k.weights[key] = 0
      k.arrive[key] = (k.values[key] - k.values[key - 1]) / step(k, key - 1, key)
      k.leave[key] = (k.values[key + 1] - k.values[key]) / step(k, key, key + 1)
    }
  }
}
