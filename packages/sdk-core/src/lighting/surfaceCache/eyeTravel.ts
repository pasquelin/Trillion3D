import { createHeap } from '../../../../math/src/sequence/heap.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { distanceSqVector3, keepNumbers } from '../../../../math/src/vector/vector.ts'
import type { CardLimits } from './cardResolution.ts'
import type { Vec3 } from './cardTypes.ts'

/**
 * THE EYES' ODOMETER, and the answers it keeps until the eyes may have changed them: an image of the surface cache asks
 * again only what the eyes' travel can have changed (`cullPlacements`, `planRequests`, `requests.ts`).
 *
 * A distance from an eye to a box that holds still moves no more than the eye does, and the least over the eyes no
 * more than the eye that moved most. So the odometer adds, at each image, how far the eye that moved most went since
 * the last image, and an answer that holds while the distance stays within its slack holds while the odometer stays
 * within that slack of its reading when it was given. Each answer waits in a heap under the reading it holds until
 * (`createWatch`); an image takes out only the answers the odometer passed. The odometer counts in tenths of a
 * micrometre (`STEPS_PER_CM`), each image's step rounded up, so its sum is exact and never short of the path.
 *
 * Every answer is given again — the heap is no longer read — when the eyes are not the same ones (one more, one less),
 * when the law's limits change, or when the translucent placements start or stop wanting cards: `epoch` moves.
 */

/** The odometer's steps in a centimetre: its readings are whole numbers of them. */
const STEPS_PER_CM = 1e5

/** What is left of a slack of `slack` centimetres once what the arithmetic of a distance may round is taken off, the
 *  coordinates it read up to `far`: a thousand times what a distance computed in doubles can be off at that size, and
 *  a millionth of the travel. Above 0 where the eyes may move at all. */
export const roomOf = (slack: number, far: number) => (slack - 1e-6 - far * 1e-12) / (1 + 1e-6)

/** The eyes' odometer of a surface cache, and what it last read. */
export interface EyeTravel {
  /** The path the eyes travelled, in steps (`STEPS_PER_CM`): at each image, the farthest any eye moved, rounded up. */
  reading: number
  /** The eyes at the last reading, three numbers each, and how many there were. */
  eyes: Float64Array
  count: number
  /** The law's limits and whether translucent placements want cards (1 or 0), as last read: when one moves, every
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
function sameLimits(travel: EyeTravel, limits: CardLimits, addTranslucent: boolean) {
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
 * eye moved since the last reading, rounded up to a whole step; other eyes — one more or one less —, other limits or
 * another `addTranslucent` move `epoch` instead, every answer to be given again.
 */
export function followEyes(
  travel: EyeTravel,
  origins: readonly Vec3[],
  limits: CardLimits,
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
  if (!same) {
    travel.count = count
    travel.epoch++
  } else if (farthest > 0)
    travel.reading += Math.ceil(Math.sqrt(farthest) * STEPS_PER_CM * (1 + 1e-9))
}

/** The reading an answer true at the reading `travel` has now holds until, the eyes free to travel `room` centimetres
 *  (`roomOf`): whole steps of it; the reading itself where none is left — the answer holds while no eye moves.
 *  `Infinity` for an answer no eye can change. */
export const heldUntil = (travel: EyeTravel, room: number) =>
  room > 0 ? travel.reading + Math.floor(room * STEPS_PER_CM) : travel.reading

/** What an answer the watch keeps carries: the reading it holds until, and its place in the watch's heap, -1 while it
 *  is in none. */
export interface Watched {
  until: number
  watchAt: number
}

/** The answers `T` held until the odometer passes their reading: one heap entry each, the answer itself; and the
 *  odometer's epoch they were given under. */
export function createWatch<T extends Watched>() {
  const heap = createHeap<T>(
    (a, b) => a.until < b.until,
    (item, at) => {
      item.watchAt = at
    },
  )
  let epoch = -1
  /** The first answer the odometer passed at `reading`, let go; none while every answer holds. */
  const passed = (reading: number) => {
    const first = heap.items[0]
    if (first === undefined || !(first.until < reading)) return undefined
    heap.take()
    first.watchAt = -1
    return first
  }
  /** Lets every answer go: all are given again. */
  const clear = () => {
    for (const item of heap.items) item.watchAt = -1
    heap.clear()
  }
  return {
    /** How many answers are held. */
    get size() {
      return heap.size
    },
    /** Holds `item`'s answer until the reading `until`, in place of what it held. */
    arm(item: T, until: number) {
      item.until = until
      if (item.watchAt >= 0) heap.settle(item.watchAt)
      else heap.push(item)
    },
    /** Lets `item`'s answer go: it is to be given again, or its item is gone. */
    disarm(item: T) {
      if (item.watchAt < 0) return
      heap.take(item.watchAt)
      item.watchAt = -1
    },
    passed,
    clear,
    /** Lists into `due`, by `key`, the answers the odometer `travel` passed, let go; true, and every answer let go
     *  with none listed, under another epoch than theirs: all are to be given again. */
    due(travel: EyeTravel, due: { add(index: number): unknown }, key: (item: T) => number) {
      if (epoch !== travel.epoch) {
        epoch = travel.epoch
        clear()
        return true
      }
      for (let item = passed(travel.reading); item; item = passed(travel.reading))
        due.add(key(item))
      return false
    },
  }
}

/** The answers a watch holds (`createWatch`). */
export type Watch<T extends Watched> = ReturnType<typeof createWatch<T>>
