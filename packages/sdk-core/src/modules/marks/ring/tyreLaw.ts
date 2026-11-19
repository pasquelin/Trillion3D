import { WHEEL_TYRE_AT, WHEEL_TYRE_WORDS } from '../../../physics/vehicle/engine.ts'
import { GROUND } from '../../../physics/body/engine.ts'
import type { VehicleMarks } from './vehicleMarksRead.ts'

/**
 * THE TYRE'S LAW, what a tyre's slide and load lay — the tyre marks' rubber and print, and the
 * vehicle sounds' squeal, heard as a mark is laid —, its figures written into `TYRE` (`TYRE_AT`),
 * never handed into a call or out of one, which V8 boxes where it does not inline it
 * (`world/animation/handOver.ts`): the load a vehicle's wheels lay their full share on
 * (`writeRestLoad`, once a step), then each wheel's (`writeTyreShares`).
 */
export const TYRE = new Float64Array(4)
/** The words of `TYRE`: the rest load (`writeRestLoad`); a wheel's slide step, load share and
 *  rubber (`writeTyreShares`). */
export const TYRE_AT = { rest: 0, slide: 1, load: 2, rubber: 3 } as const

/** Writes `TYRE`'s rest load: `marks.loadRest`, else the mean load of the `count` wheels on the
 *  ground, their tyre words from `first` (`WHEEL_TYRE_AT`); 0 where none touches it. */
export function writeRestLoad(
  marks: VehicleMarks,
  count: number,
  floats: Float32Array,
  first: number,
) {
  const given = marks.loadRest
  if (given !== null) {
    TYRE[TYRE_AT.rest] = given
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
  TYRE[TYRE_AT.rest] = on ? sum / on : 0
}

/**
 * Writes `TYRE`'s shares of a wheel on the ground, its tyre words at `t`, its ground's at `g` of
 * `ground` (`GROUND`, `readGroundMatter`), its vehicle's rest load written (`writeRestLoad`): its
 * slide's smooth step from the marks' `slideStart` to their `slideFull` — the slide the hypotenuse
 * of `slideAlong` and `slideAcross` —; its load's share, `2k / (1 + k)` of `k` its load over the
 * rest (1 on it, rising slower past it, none without load or rest); and the rubber it lays, the
 * ground's rubber times both, at most 1.
 */
export function writeTyreShares(
  marks: VehicleMarks,
  floats: Float32Array,
  t: number,
  ground: Float64Array,
  g: number,
) {
  const rest = TYRE[TYRE_AT.rest],
    load = floats[t + WHEEL_TYRE_AT.load],
    k = load > 0 && rest > 0 ? load / rest : 0,
    share = (2 * k) / (1 + k)
  const along = floats[t + WHEEL_TYRE_AT.slideAlong],
    across = floats[t + WHEEL_TYRE_AT.slideAcross],
    slide = Math.sqrt(along * along + across * across),
    { slideStart, slideFull } = marks,
    x = Math.min(1, Math.max(0, (slide - slideStart) / (slideFull - slideStart))),
    u = x * x * (3 - 2 * x)
  TYRE[TYRE_AT.slide] = u
  TYRE[TYRE_AT.load] = share
  TYRE[TYRE_AT.rubber] = Math.min(1, ground[g + GROUND.rubber] * u * share)
}
