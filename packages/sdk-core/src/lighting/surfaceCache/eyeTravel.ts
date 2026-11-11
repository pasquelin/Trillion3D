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
 * within that slack of its reading when it was given. Each answer keeps the reading it holds until, in buckets of
 * readings each twice as long as the one before (`createWatch`): an image that did not move reads none, one that did
 * reads the answers it passed and those of their bucket, and takes out the passed ones. The odometer counts
 * in tenths of a micrometre (`STEPS_PER_CM`), each image's step rounded up, so its sum is exact and never short of the
 * path, up to `MAX_READING`.
 *
 * Every answer is given again — the readings kept are no longer read — when the eyes are not the same ones (one more,
 * one less, or one that is not a point: a coordinate not finite), when the odometer would pass `MAX_READING` (an eye
 * gone so far that a step would no longer count), when the law's limits change, or when the translucent placements
 * start or stop wanting cards: `epoch` moves, and the odometer reads 0 again.
 */

/** The odometer's steps in a centimetre: its readings are whole numbers of them. */
const STEPS_PER_CM = 1e5

/** The most the odometer reads, some 450 000 km of travel: below it a reading, and a reading with a room of as many
 *  steps added (`heldUntil`), are whole numbers a double holds exactly, so no step is lost to rounding. */
const MAX_READING = 2 ** 52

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
 * eye moved since the last reading, rounded up to a whole step; other eyes — one more or one less —, an eye now or
 * last read that is not a point (its step not finite) or a step past `MAX_READING`, other limits or another
 * `addTranslucent` move `epoch` instead, every answer to be given again, from a reading of 0.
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
  const step = Math.ceil(Math.sqrt(farthest) * STEPS_PER_CM * (1 + 1e-9))
  if (!same || !(travel.reading + step <= MAX_READING)) {
    travel.count = count
    travel.reading = 0
    travel.epoch++
  } else travel.reading += step
}

/** The reading an answer true at the reading `travel` has now holds until, the eyes free to travel `room` centimetres
 *  (`roomOf`): whole steps of it; the reading itself where none is left — the answer holds while no eye moves.
 *  `Infinity` for an answer no eye can change. */
export const heldUntil = (travel: EyeTravel, room: number) =>
  room > 0 ? travel.reading + Math.floor(room * STEPS_PER_CM) : travel.reading

/** No answer held at an index: none is ever passed. */
const NONE = Infinity

/** @internal While on, every image gives every answer again, in one walk of them all (`createWatch`'s `due`): the
 *  walk of every placement and every card at each image the held answers are drawn against
 *  (`tests/gpu/lighting/cache-walk.gpu.ts`). */
export const everyAnswerAgain = { on: false }

/** A watch's buckets: 0 holds the answers held until its base reading, `b` above it those held until a reading that
 *  first differs from the base at bit `b - 1`; readings are whole numbers up to `MAX_READING`, 2^52. */
const BUCKETS = 54

/** The bucket of the reading `until` over the base `base` (`BUCKETS`), both whole numbers up to `MAX_READING`: 0 at
 *  the base or below, else one more than the highest bit where they differ. */
function bucketOf(until: number, base: number) {
  if (!(until > base)) return 0
  const high = Math.floor(until / 2 ** 32) ^ Math.floor(base / 2 ** 32)
  return high !== 0 ? 64 - Math.clz32(high) : 32 - Math.clz32(until ^ base)
}

/** The answers a watch holds (`createWatch`), each in a bucket by the reading it holds until over `base`
 *  (`bucketOf`), a list linked through the indices. */
interface Buckets {
  /** By index: the reading its answer holds until, `NONE` where none is held; the next and the previous index in its
   *  bucket, -1 for none. */
  until: Float64Array
  next: Int32Array
  prev: Int32Array
  /** By bucket: its first index, -1 for none, and how many it holds; and how many are held in all. */
  readonly first: Int32Array
  readonly sizes: Int32Array
  held: number
  /** No reading held is below it. */
  base: number
}

/** What a watch did since it was made: the passes over every number it holds, the answers it listed one by one, and
 *  those it read and kept. */
interface WatchCounts {
  scans: number
  listed: number
  kept: number
}

/** Puts the answer at `index` first in the bucket `bucket` of `held`. */
function link(held: Buckets, index: number, bucket: number) {
  const head = held.first[bucket]
  held.next[index] = head
  held.prev[index] = -1
  if (head >= 0) held.prev[head] = index
  held.first[bucket] = index
  held.sizes[bucket]++
}

/** Lets the answer at `index` go from `held`, where one is: it is to be given again, or its item is gone. */
function letGo(held: Buckets, index: number) {
  if (!(index < held.until.length) || held.until[index] === NONE) return
  const bucket = bucketOf(held.until[index], held.base)
  const after = held.next[index],
    before = held.prev[index]
  if (before >= 0) held.next[before] = after
  else held.first[bucket] = after
  if (after >= 0) held.prev[after] = before
  held.sizes[bucket]--
  held.until[index] = NONE
  held.held--
}

/** Holds the answer at `index` in `held` until the reading `reading`, in place of what it held; one past
 *  `MAX_READING`, which the odometer never passes, until `MAX_READING`. */
function hold(held: Buckets, index: number, reading: number) {
  if (index >= held.until.length) {
    held.until = resized(held.until, index + 1, NONE)
    held.next = resized(held.next, held.until.length)
    held.prev = resized(held.prev, held.until.length)
  }
  letGo(held, index)
  if (reading === NONE) return
  held.until[index] = Math.min(reading, MAX_READING)
  link(held, index, bucketOf(held.until[index], held.base))
  held.held++
}

/** How many answers of `held` the odometer at `reading`, in the bucket `top` over the base, passed: all of the
 *  buckets below, and those of `top` held until before it — not read where those below are most already. */
function countPassed(held: Buckets, reading: number, top: number) {
  let passed = 0
  for (let bucket = 0; bucket < top; bucket++) passed += held.sizes[bucket]
  if (passed + passed > held.held) return passed
  for (let index = held.first[top]; index >= 0; index = held.next[index])
    if (held.until[index] < reading) passed++
  return passed
}

/** Lists into `due` the indices of the answers of `held` the odometer at `reading`, in the bucket `top` over the
 *  base, passed, and lets them go; the others of `top` go to the buckets below over `reading`, the new base. */
function listPassed(
  held: Buckets,
  reading: number,
  top: number,
  due: { add(index: number): unknown },
  counts: WatchCounts,
) {
  const { until, next, first, sizes } = held
  for (let bucket = 0; bucket <= top; bucket++) {
    let index = first[bucket]
    first[bucket] = -1
    held.held -= sizes[bucket]
    sizes[bucket] = 0
    while (index >= 0) {
      const after = next[index]
      if (until[index] < reading) {
        due.add(index)
        until[index] = NONE
        counts.listed++
      } else {
        link(held, index, bucketOf(until[index], reading))
        held.held++
        counts.kept++
      }
      index = after
    }
  }
  held.base = reading
}

/**
 * The answers held until the odometer passes their reading, by index — a placement's id, a mesh cards' index —, and
 * the odometer's epoch they were given under. Each answer sits in a bucket by the reading it holds until over the
 * watch's base (`bucketOf`), a list linked through the indices: the buckets are spans of readings one after another,
 * each twice as long as the one before. An image whose reading passed the base lets go of every answer of the buckets
 * below the reading's own, reads that bucket alone — its passed answers let go, the others put in the buckets below,
 * over the reading as the new base —, and leaves the buckets above as they are. So an image reads the answers it
 * passes and those about to be passed, an answer moves down once a bucket at most in its life, and holding or letting
 * go of one is a few writes: what an image costs is the answers that expire, not those held (`cacheWalkCost.test.ts`).
 */
export function createWatch() {
  const held: Buckets = {
    until: new Float64Array(64).fill(NONE),
    next: new Int32Array(64),
    prev: new Int32Array(64),
    first: new Int32Array(BUCKETS).fill(-1),
    sizes: new Int32Array(BUCKETS),
    held: 0,
    base: 0,
  }
  let epoch = -1
  const counts: WatchCounts = { scans: 0, listed: 0, kept: 0 }
  return {
    counts,
    /** Holds the answer at `index` until the reading `reading`, in place of what it held (`hold`). */
    arm: (index: number, reading: number) => hold(held, index, reading),
    /** Lets the answer at `index` go: it is to be given again, or its item is gone. */
    disarm: (index: number) => letGo(held, index),
    /** Lists into `due` the indices of the answers the odometer `travel` passed, let go; true, and every answer let go
     *  with none listed, under another epoch than theirs, or where it passed most of them at once — a jump —: all are
     *  to be given again, in one walk. */
    due(travel: EyeTravel, due: { add(index: number): unknown }) {
      const { reading } = travel
      if (epoch === travel.epoch && !everyAnswerAgain.on) {
        if (!(reading > held.base)) return false
        const top = bucketOf(reading, held.base)
        if (2 * countPassed(held, reading, top) <= held.held) {
          listPassed(held, reading, top, due, counts)
          return false
        }
      }
      epoch = travel.epoch
      counts.scans++
      held.until.fill(NONE)
      held.first.fill(-1)
      held.sizes.fill(0)
      held.held = 0
      held.base = reading
      return true
    },
  }
}

/** The answers a watch holds (`createWatch`). */
export type Watch = ReturnType<typeof createWatch>
