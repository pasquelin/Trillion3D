import { nextPow2 } from '../../../../math/src/scalar/integers.ts'
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { distanceSqVector3, keepNumbers } from '../../../../math/src/vector/vector.ts'
import { cardResLevel, viewerDistance, type CardLimits } from './cardResolution.ts'
import type { MeshCardsInstance } from './cardTypes.ts'
import type { SurfaceCache } from './state.ts'

/**
 * WHAT THE LAW LAST SAID OF A MESH CARDS, so that an image asks it only about the mesh cards whose answers may have
 * changed (`planSlice`). The law's level of a card never rises as the eye's distance to its box grows
 * (`cardResLevel`: a division, a minimum, a truncation and powers of two, each monotonic in floating point too), and
 * that distance — the least over the eyes of a point's distance to a box, held at a metre at least — moves no more
 * than the eyes do in the space of the mesh cards. So a card the law gives the same level at its distance less a
 * slack and plus that slack keeps that level while every eye stays within the slack of where it was asked.
 *
 * An image leaves a mesh cards unasked only where asking would change nothing: every card at the level its coarsest
 * mip was made for (it asks nothing) or, kept by none, already out of the atlas (nothing to take out), the eyes
 * within the least slack of its cards and the law's limits those it was asked under. What it keeps lives on the
 * mesh cards (`MeshCardsInstance.lawEyes`, `lawSlack`, `lawStamp`): one made anew has no slack and is asked; a new
 * scale, which changes its cards' boxes, takes its slack away (`moveMeshCards`), while a move or a turn reaches it
 * through the eyes, taken in its space.
 */

/** Whether the law's answers about `instance` hold for an image whose eyes in its space are `eyes`, under the
 *  limits' stamp `stamp`: its last asking left a slack, under that stamp, and no eye moved as far. Each step of a
 *  distance's sum is rounded: the test keeps a millionth of a centimetre and a millionth of the move apart, and a
 *  trillionth of the eyes' coordinates. */
export function lawHolds(instance: MeshCardsInstance, eyes: Float64Array, stamp: number) {
  const { lawEyes, lawSlack } = instance
  if (!(lawSlack > 0) || instance.lawStamp !== stamp || lawEyes.length !== eyes.length) return false
  let moved = 0,
    far = 0
  for (let e = 0; e < eyes.length; e += 3) {
    moved = Math.max(moved, distanceSqVector3(eyes, lawEyes, e, e))
    far = Math.max(far, Math.abs(eyes[e]), Math.abs(eyes[e + 1]), Math.abs(eyes[e + 2]))
  }
  return Math.sqrt(moved) * (1 + 1e-6) + 1e-6 + far * 1e-12 < lawSlack
}

/** What the asking of `instance` under `stamp` at the eyes `eyes` left: `slack`, the least over its cards. */
export function noteLaw(
  instance: MeshCardsInstance,
  eyes: Float64Array,
  stamp: number,
  slack: number,
) {
  if (instance.lawEyes.length !== eyes.length) instance.lawEyes = new Float64Array(eyes.length)
  instance.lawEyes.set(eyes)
  instance.lawSlack = slack
  instance.lawStamp = stamp
}

/** The slack the law's own steps give a card at `distance` and `level`: the nearer of the two distances where the
 *  truncated texels leave their power of two, or the greatest distance; none where a cap or the fixed resolution
 *  holds the texels (the quarters of `lawSlack` find it). */
function stepSlack(
  distance: number,
  level: number,
  maxExtent: number,
  scale: number,
  limits: CardLimits,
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
 *  the distance; a card past the law (-1) stays past it farther. The near end is read as the law reads a distance,
 *  held at a metre (`viewerDistance`): below, its arithmetic means nothing. The arguments after `level` are the
 *  law's. */
function says(
  slack: number,
  distance: number,
  level: number,
  maxExtent: number,
  resolutionScale: number,
  minResolution: number,
  limits: CardLimits,
) {
  return (
    slack > 0 &&
    cardResLevel(
      viewerDistance(distance - slack),
      maxExtent,
      resolutionScale,
      minResolution,
      limits,
    ) === level &&
    (level < 0 ||
      cardResLevel(distance + slack, maxExtent, resolutionScale, minResolution, limits) === level)
  )
}

/** How far the eye's distance `distance` to a card may move with the law still saying `level`, no farther than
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
  limits: CardLimits,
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

/** The law's limits as `limitsStamp` reads them, one number each. */
const LIMITS = new Float64Array(6)

/** The stamp of the law's `limits` for `cache`: the same while they are, moved when one of them changes, so a mesh
 *  cards asked under other limits is asked again. */
export function limitsStamp(cache: SurfaceCache, limits: CardLimits) {
  LIMITS[0] = limits.texelDensity
  LIMITS[1] = limits.maxTexelDensity
  LIMITS[2] = limits.maxResolution
  LIMITS[3] = limits.minResolution
  LIMITS[4] = limits.maxDistance
  LIMITS[5] = limits.fixedResolution
  if (!keepNumbers(cache.lawLimits, LIMITS)) cache.lawStamp++
  return cache.lawStamp
}
