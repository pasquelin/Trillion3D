import { createExpiryQueue } from '../../../../math/src/sequence/expiryQueue.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { distanceSqVector3, keepNumbers } from '../../../../math/src/vector/vector.ts'
import type { ImprintLimits } from './imprintResolution.ts'
import type { Vec3 } from './imprintTypes.ts'

/**
 * THE EYES' ODOMETER, and the answers it keeps until the eyes may have changed them: an image of the surface atlas asks
 * again only what the eyes' travel can have changed (`cullPlacements`, `placementCull.ts`; `planRequests`,
 * `requests.ts`).
 *
 * A distance from an eye to a box that holds still moves no more than the eye does, and the least over the eyes no
 * more than the eye that moved most. So the odometer adds, at each image, how far the eye that moved most went since
 * the last image, and an answer that holds while the distance stays within its slack holds while the odometer stays
 * within that slack of its reading when it was given. Each answer keeps the reading it holds until in the engine's
 * monotone expiry queue (`createWatch`): an image that did not move reads none, one that did reads the answers it
 * passed and those of their bucket, and takes out the passed ones. The odometer counts
 * in tenths of a micrometre (`STEPS_PER_CM`), each image's step rounded up, so its sum is exact and never short of the
 * path, up to `MAX_READING`.
 *
 * Every answer is given again — the readings kept are no longer read — when the eyes are not the same ones (one more,
 * one less, or one that is not a point: a coordinate not finite), when the odometer would pass `MAX_READING` (an eye
 * gone so far that a step would no longer count), when the law's limits change, or when the translucent placements
 * start or stop wanting imprints: `epoch` moves, and the odometer reads 0 again.
 */

/** The odometer's steps in a centimetre: its readings are whole numbers of them. */
const STEPS_PER_CM = 1e5

/** The most the odometer reads, some 450 000 km of travel: below it a reading, and a reading with a room of as many
 *  steps added (`heldUntil`), are whole numbers a double holds exactly, so no step is lost to rounding. */
const MAX_READING = 2 ** 52

/** What is left of a slack of `slack` centimetres once what the arithmetic of a distance may round is taken off: a
 *  micrometre, and a millionth of the travel. A distance is read from an eye and a box near each other, whose
 *  coordinates' difference a double holds exactly however far from the origin they lie, so what it rounds follows the
 *  distance, not the coordinates (`cacheWalk.test.ts`: a world a million kilometres away). Above 0 where the eyes may
 *  move at all. */
export const roomOf = (slack: number) => (slack - 1e-6) / (1 + 1e-6)

/** The eyes' odometer of a surface atlas, and what it last read. */
export interface EyeTravel {
  /** The path the eyes travelled, in steps (`STEPS_PER_CM`): at each image, the farthest any eye moved, rounded up. */
  reading: number
  /** The eyes at the last reading, three numbers each, and how many there were. */
  eyes: Float64Array
  count: number
  /** The law's limits and whether translucent placements want imprints (1 or 0), as last read: when one moves, every
   *  answer is given again. */
  readonly limits: Float64Array
  /** Moves whenever every answer must be given again: other eyes, other limits. */
  epoch: number
}

/** An odometer that has read nothing yet: its first image gives every answer. */
export const createEyeTravel = (): EyeTravel => ({
  reading: 0,
  eyes: new Float64Array(6),
  count: -1,
  limits: new Float64Array(7).fill(Number.NaN),
  epoch: 0,
})

/** The limits and the translucent flag `followEyes` reads, one number each. */
const LIMITS = new Float64Array(7)

/** Whether `limits` and `addTranslucent` are those `travel` last read; they are the ones read from now. */
function sameLimits(travel: EyeTravel, limits: ImprintLimits, addTranslucent: boolean) {
  LIMITS[0] = limits.texelDensity
  LIMITS[1] = limits.maxTexelDensity
  LIMITS[2] = limits.maxResolution
  LIMITS[3] = limits.minResolution
  LIMITS[4] = limits.maxDistance
  LIMITS[5] = limits.fixedResolution
  LIMITS[6] = addTranslucent ? 1 : 0
  return keepNumbers(travel.limits, LIMITS)
}

/**
 * Reads the image's eyes `origins` (centimetres) under the law's `limits`: the odometer moves on by the farthest any
 * eye moved since the last reading, rounded up to a whole step; other eyes — one more or one less —, an eye now or
 * last read that is not a point (its step not finite) or a step past `MAX_READING`, other limits or another
 * `addTranslucent` move `epoch` instead, every answer to be given again, from a reading of 0.
 */
export function followEyes(
  travel: EyeTravel,
  origins: readonly Vec3[],
  limits: ImprintLimits,
  addTranslucent: boolean,
) {
  const count = origins.length
  if (travel.eyes.length < count * 3) travel.eyes = resized(travel.eyes, count * 3)
  const { eyes } = travel
  const same = sameLimits(travel, limits, addTranslucent) && count === travel.count
  let farthest = 0
  for (let eye = 0; eye < count; eye++) {
    const origin = origins[eye]
    if (same) farthest = Math.max(farthest, distanceSqVector3(origin, eyes, 0, eye * 3))
    for (let k = 0; k < 3; k++) eyes[eye * 3 + k] = origin[k]
  }
  const step = Math.ceil(Math.sqrt(farthest) * STEPS_PER_CM * (1 + 1e-9))
  if (!same || !(travel.reading + step <= MAX_READING)) {
    travel.count = count
    travel.reading = 0
    travel.epoch++
  } else travel.reading += step
}

/** The reading an answer true at the reading `travel` has now holds until, the eyes free to travel `room` centimetres
 *  (`roomOf`): whole steps of it, never past `MAX_READING`, which the odometer does not pass — so an answer no eye can
 *  change is held there too, and counts among those a jump is weighed against (`createWatch`) —; the reading itself
 *  where none is left — the answer holds while no eye moves. */
export function heldUntil(travel: EyeTravel, room: number) {
  return room > 0
    ? Math.min(travel.reading + Math.floor(room * STEPS_PER_CM), MAX_READING)
    : travel.reading
}

/**
 * The answers held until the odometer passes the reading they hold until, by index — a placement's id, a mesh imprints'
 * index —, in the engine's monotone expiry queue (`math/src/sequence/expiryQueue.ts`), and the odometer's epoch they
 * were given under: an image reads the answers its reading passed and those of their bucket, never every one it
 * holds (`cacheWalkCost.test.ts`).
 */
export function createWatch() {
  const queue = createExpiryQueue()
  let epoch = -1
  return {
    /** Holds the answer at `index` until the reading `until` (`heldUntil`), in place of what it held. */
    arm: queue.hold,
    /** Lets the answer at `index` go: it is to be given again, or its item is gone. */
    disarm: queue.release,
    /** Lists into `due` the indices of the answers the odometer `travel` passed, let go, and returns how many answers
     *  it read (`expire`); -1, every answer let go with none listed, under another epoch than theirs, or where it
     *  passed most of them at once — a jump —: all are to be given again, in one walk. */
    due(travel: EyeTravel, due: { add(index: number): unknown }) {
      if (epoch === travel.epoch) return queue.expire(travel.reading, due)
      epoch = travel.epoch
      queue.clear(travel.reading)
      return -1
    },
  }
}

/** The answers a watch holds (`createWatch`). */
export type Watch = ReturnType<typeof createWatch>
