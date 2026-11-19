import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { WHEEL_TYRE_AT, WHEEL_TYRE_WORDS } from '../../../physics/vehicle/engine.ts'
import { GROUND } from '../../../physics/body/engine.ts'
import type { VehicleMarks } from './vehicleMarksRead.ts'

/**
 * THE TYRE'S LAW, what a tyre's slide and load lay — the tyre marks' rubber and print, and the
 * vehicle sounds' squeal, heard as a mark is laid —, its figures written into words, never handed
 * into a call or out of one, which V8 boxes where it does not inline it
 * (`world/animation/handOver.ts`): the load a vehicle's wheels lay their full share on
 * (`writeRestLoad`, once a step, into `REST`), then each wheel's shares, into its grounds' words
 * (`writeTyreShares`, `TYRE_SHARE`).
 */
const REST = new Float64Array(1)
/** A wheel's tyre's shares from their first word, as `writeTyreShares` writes them: its slide's
 *  step, its load's share and the rubber it lays. */
export const TYRE_SHARE = { slide: 0, load: 1, rubber: 2 } as const
/** Words of a wheel's tyre's shares (`TYRE_SHARE`). */
export const TYRE_SHARE_WORDS = 3

/** Writes the rest load (`REST`): `marks.loadRest`, else the mean load of the `count` wheels on the
 *  ground, their tyre words from `first` (`WHEEL_TYRE_AT`); 0 where none touches it. */
export function writeRestLoad(
  marks: VehicleMarks,
  count: number,
  floats: Float32Array,
  first: number,
) {
  const given = marks.loadRest
  if (given !== null) {
    REST[0] = given
    return
  }
  let sum = 0,
    on = 0
  for (let w = 0; w < count; w++) {
    const t = first + w * WHEEL_TYRE_WORDS
    if (floats[t + WHEEL_TYRE_AT.onGround] !== 1) continue
    sum += floats[t + WHEEL_TYRE_AT.load]
    on++
  }
  REST[0] = on ? sum / on : 0
}

/**
 * Writes into `ground` from word `shares` (`TYRE_SHARE`) the shares of a wheel on the ground, its
 * tyre words at `t`, its ground's at `g` of `ground` (`GROUND`, `readGroundMatter`), its vehicle's
 * rest load written (`writeRestLoad`): its slide's smooth step from the marks' `slideStart` to
 * their `slideFull` — the slide the hypotenuse of `slideAlong` and `slideAcross` —; its load's
 * share, `2k / (1 + k)` of `k` its load over the rest (1 on it, rising slower past it, none without
 * load or rest); and the rubber it lays, the ground's rubber times both, at most 1.
 */
export function writeTyreShares(
  marks: VehicleMarks,
  floats: Float32Array,
  t: number,
  ground: Float64Array,
  g: number,
  shares: number,
) {
  const rest = REST[0],
    load = floats[t + WHEEL_TYRE_AT.load],
    k = load > 0 && rest > 0 ? load / rest : 0,
    share = (2 * k) / (1 + k)
  const along = floats[t + WHEEL_TYRE_AT.slideAlong],
    across = floats[t + WHEEL_TYRE_AT.slideAcross],
    slide = Math.sqrt(along * along + across * across),
    { slideStart, slideFull } = marks,
    x = clamp((slide - slideStart) / (slideFull - slideStart), 0, 1),
    u = x * x * (3 - 2 * x)
  ground[shares + TYRE_SHARE.slide] = u
  ground[shares + TYRE_SHARE.load] = share
  ground[shares + TYRE_SHARE.rubber] = Math.min(1, ground[g + GROUND.rubber] * u * share)
}
