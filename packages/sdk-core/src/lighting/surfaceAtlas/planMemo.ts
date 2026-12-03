import { nextPow2 } from '../../../../math/src/scalar/integers.ts'
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { createMarkedList } from '../../../../math/src/sequence/markedList.ts'
import { distanceSqVector3 } from '../../../../math/src/vector/vector.ts'
import {
  BIN_BASE_DISTANCE,
  DISTANCE_BINS,
  imprintResLevel,
  distanceBin,
  viewerDistance,
  type ImprintLimits,
} from './imprintResolution.ts'
import type { MeshImprintsInstance } from './imprintTypes.ts'
import { createWatch, heldUntil, roomOf, type Watch } from './eyeTravel.ts'
import type { HeldRequest, IndexList, SurfaceAtlas, SurfaceRequest } from './state.ts'

/**
 * WHAT THE LAW LAST SAID OF A MESH IMPRINTS, so that an image asks it only about the mesh imprints whose answers may have
 * changed (`planRequests`). The law's level of an imprint never rises as the eye's distance to its box grows
 * (`imprintResLevel`: a division, a minimum, a truncation and powers of two, each monotonic in floating point too), nor
 * does the bin of a request fall (`distanceBin`), and that distance — the least over the eyes of a point's distance
 * to a box, held at a metre at least — moves no more than the eyes do in the space of the mesh imprints. So an imprint the
 * law gives the same level, and its request the same bin, at its distance less a slack and plus that slack keeps
 * them while every eye stays within the slack of where it was asked: its answers — the levels, and the requests of
 * the imprints still waiting for room in the atlas — stand, and are given again as they are.
 *
 * The answers wait under the eyes' odometer (`eyeTravel.ts`) until the eyes may have travelled the least slack of
 * their imprints; then the eyes, taken in the space of the mesh imprints, are measured against where they were asked
 * (`lawRoom`): within the slack the answers wait again, for what is left of it, else the law is asked. What it keeps
 * lives on the mesh imprints (`MeshImprintsInstance.lawEyes`, `lawSlack`, `lawRequests`). It is asked again at once
 * (`askAgain`) when it is made, when one of its imprints gets its coarsest mip (its request is served), and when a new
 * scale gives its imprints other boxes; a move or a turn has the eyes measured again in its space (`lookAgain`).
 */

/** What the law's asking of the mesh imprints keeps between images (`planRequests`). */
export interface MeshImprintsLaw {
  /** The mesh imprints whose answers hold until the eyes travel past them, and the odometer's epoch they were given
   *  under. */
  readonly watch: Watch
  /** The mesh imprints asked again at the next image, by index: made, moved, an imprint served, or gone; `sorting`, what
   *  their sort works through (`sortStable`). */
  readonly due: IndexList
  sorting: Int32Array
  /** The mesh imprints whose imprints asked for their coarsest mip when last asked, ascending, `waitingCount` of them;
   *  `next`, the list the next image writes. */
  waiting: Int32Array
  waitingCount: number
  next: Int32Array
  /** The image's requests in the order they are cut, the first `requestCount` of `requests` (written in place, never
   *  made shorter: an image makes no list), among them the finer pages the feedback asked for (the first of
   *  `finer`, held and written again by each image); the imprints it takes out of the atlas, the requests in each bin,
   *  and the requests it serves. */
  readonly requests: SurfaceRequest[]
  requestCount: number
  readonly finer: HeldRequest[]
  readonly hide: IndexList
  readonly histogram: Int32Array
  readonly served: SurfaceRequest[]
}

/** A law that holds no answer: its first image asks every mesh imprints. */
export const createLaw = (): MeshImprintsLaw => ({
  watch: createWatch(),
  due: createMarkedList(),
  sorting: new Int32Array(64),
  waiting: new Int32Array(64),
  waitingCount: 0,
  next: new Int32Array(64),
  requests: [],
  requestCount: 0,
  finer: [],
  hide: createMarkedList(),
  histogram: new Int32Array(DISTANCE_BINS),
  served: [],
})

/** The law asks `instance` about its imprints at the next image, whatever it said: it is new or gone, one of its imprints
 *  was served, or its boxes changed. */
export function askAgain(cache: SurfaceAtlas, instance: MeshImprintsInstance) {
  instance.lawSlack = 0
  lookAgain(cache, instance)
}

/** The next image measures the eyes against where `instance` was asked, in its space: it moved or turned. */
export function lookAgain(cache: SurfaceAtlas, instance: MeshImprintsInstance) {
  cache.law.watch.disarm(instance.index)
  cache.law.due.add(instance.index)
}

/** How far the eyes in the space of `instance`, `eyes`, may still travel with the law's answers about it standing,
 *  in centimetres (`roomOf`): its slack less how far an eye moved since it was asked and what the arithmetic may
 *  round; none (below 0) where the answers may have changed or it must be asked. */
export function lawRoom(instance: MeshImprintsInstance, eyes: Float64Array) {
  const { lawEyes, lawSlack } = instance
  if (!(lawSlack > 0) || lawEyes.length !== eyes.length) return -1
  let moved = 0
  for (let e = 0; e < eyes.length; e += 3)
    moved = Math.max(moved, distanceSqVector3(eyes, lawEyes, e, e))
  return roomOf(lawSlack - Math.sqrt(moved) * (1 + 1e-6))
}

/** What the asking of `instance` at the eyes `eyes`, in its space, left: `slack`, the least over its imprints; its
 *  answers wait under the eyes' odometer for as long as it allows. */
export function noteLaw(
  cache: SurfaceAtlas,
  instance: MeshImprintsInstance,
  eyes: Float64Array,
  slack: number,
) {
  if (instance.lawEyes.length !== eyes.length) instance.lawEyes = new Float64Array(eyes.length)
  instance.lawEyes.set(eyes)
  instance.lawSlack = slack
  holdLaw(cache, instance, lawRoom(instance, eyes))
}

/** The law's answers about `instance` wait while the eyes travel less than `room` centimetres in the space of its
 *  mesh imprints: the odometer counts the world's, which the turn may stretch (`MeshImprintsInstance.stretch`). */
export const holdLaw = (cache: SurfaceAtlas, instance: MeshImprintsInstance, room: number) =>
  cache.law.watch.arm(instance.index, heldUntil(cache.travel, room / instance.stretch))

/** The slack the law's own steps give an imprint at `distance` and `level`: the nearer of the two distances where the
 *  truncated texels leave their power of two, or the greatest distance; none where a cap or the fixed resolution
 *  holds the texels (the quarters of `lawSlack` find it). */
function stepSlack(
  distance: number,
  level: number,
  maxExtent: number,
  scale: number,
  limits: ImprintLimits,
) {
  const density = limits.texelDensity * maxExtent * scale
  const texels = density / distance
  if (
    limits.fixedResolution > 0 ||
    level < 0 ||
    texels < 1 ||
    texels >= limits.maxTexelDensity * maxExtent ||
    Math.trunc(texels) >= limits.maxResolution
  )
    return 0
  const upper = nextPow2(Math.trunc(texels))
  const near = density / (upper + 1),
    far = Math.min(density / (upper / 2 + 1), limits.maxDistance)
  return clampLowWins(distance - near, 0, far - distance) * (1 - 1e-6)
}

/** Whether the law says `level` at `distance` less `slack` and plus it, and so all between, as it never rises with
 *  the distance; an imprint past the law (-1) stays past it farther. The near end is read as the law reads a distance,
 *  held at a metre (`viewerDistance`): below, its arithmetic means nothing. The arguments after `level` are the
 *  law's. */
function says(
  slack: number,
  distance: number,
  level: number,
  maxExtent: number,
  resolutionScale: number,
  minResolution: number,
  limits: ImprintLimits,
) {
  return (
    slack > 0 &&
    imprintResLevel(
      viewerDistance(distance - slack),
      maxExtent,
      resolutionScale,
      minResolution,
      limits,
    ) === level &&
    (level < 0 ||
      imprintResLevel(distance + slack, maxExtent, resolutionScale, minResolution, limits) ===
        level)
  )
}

/** How far the eye's distance `distance` to an imprint may move with the law still saying `level`, no farther than
 *  `bound`: `bound` itself where the law says `level` over it, else the first of the law's own step (`stepSlack`),
 *  `distance / 4`, `/ 16` and `/ 64` below `bound` over which it does, 0 for none. The law says a level over a span
 *  only if it says it over every shorter one, so none above `bound` is asked once it failed. The arguments from
 *  `level` on are the law's. */
export function lawSlack(
  distance: number,
  level: number,
  maxExtent: number,
  resolutionScale: number,
  minResolution: number,
  limits: ImprintLimits,
  bound = Infinity,
) {
  if (
    bound < Infinity &&
    says(bound, distance, level, maxExtent, resolutionScale, minResolution, limits)
  )
    return bound
  const step = stepSlack(distance, level, maxExtent, resolutionScale, limits)
  if (
    step < bound &&
    says(step, distance, level, maxExtent, resolutionScale, minResolution, limits)
  )
    return step
  for (let slack = distance / 4; slack >= distance / 64; slack /= 4)
    if (
      slack < bound &&
      says(slack, distance, level, maxExtent, resolutionScale, minResolution, limits)
    )
      return slack
  return 0
}

/** Whether a request whose imprint is at `distance`, pushed back by `push`, falls in `bin` with the distance less
 *  `slack` and plus it, and so all between, as the bin never falls with the distance; the near end held at a metre
 *  (`viewerDistance`), as the law reads it. */
const sits = (slack: number, distance: number, push: number, bin: number) =>
  slack > 0 &&
  distanceBin(viewerDistance(distance - slack) + push) === bin &&
  distanceBin(distance + slack + push) === bin

/** How far the eye's distance `distance` to an imprint whose request is pushed back by `push` and falls in `bin` may move
 *  with the request still falling in `bin`, no farther than `bound`: `bound` itself where it does over it, else the
 *  span to the nearer edge of the bin (`distanceBin`: from the base, the powers of two), 0 for none.
 *  Where `distanceBin`'s own arithmetic turns lies an ulp from the edge, far inside the margin the room of a slack
 *  leaves (`roomOf`): the span's ends need no check (`slackRoom.test.ts`). */
export function binSlack(distance: number, push: number, bin: number, bound: number) {
  if (bound < Infinity && sits(bound, distance, push, bin)) return bound
  const pushed = distance + push
  const low = bin === 0 ? -Infinity : BIN_BASE_DISTANCE + 2 ** bin
  const high = bin === DISTANCE_BINS - 1 ? Infinity : BIN_BASE_DISTANCE + 2 ** (bin + 1)
  // The distance never goes below a metre: an edge under the nearest it can be is never met.
  const below = viewerDistance(0) + push >= low ? Infinity : pushed - low
  const edge = Math.min(below, high - pushed)
  return edge > 0 && edge < bound ? edge : 0
}
