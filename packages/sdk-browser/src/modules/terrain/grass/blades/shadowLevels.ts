import {
  PAGED_SHADOW_CM_PER_UNIT,
  PAGED_SHADOW_LEVEL0_TEXELS,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { HALF_PI } from '../../../../../../math/src/constants.ts'
import { WIND_SWIRL } from '../../../../scene/wind/windWgsl.ts'
import { BLADE_WIND_HALF } from './bladeWgsl.ts'

/**
 * THE LEVELS OF THE SUNS' CLIPMAPS THE BLADES CAST INTO, and the changes they tell the shadow
 * maps (`shadowPass.ts` draws them): the processor's half of the blades' shadows.
 *
 * A sun's clipmap level `l` is a map `4 · 2^(l+1)` centimetres across (`../../../shadows/pagedShadow/
 * clipmap.ts`), `PAGED_SHADOW_LEVEL0_TEXELS` texels a side: a pixel `d` centimetres from the eye
 * reads about level `⌊log2 d⌋`. The blades cast into every level up to the one that holds their
 * shadow's distance (`bladeShadowLast`): their shadows reach that level's outer ring, between the
 * distance and twice it, and stop at a level's edge, which moves with the eye as the levels do —
 * a page of a level, once drawn, holds the same blades whatever the eye, so a cached page never
 * disagrees with one drawn later. Past it the contact shadows and the ambient occlusion take over.
 *
 * The wind is cut by level too (`bladeShadowWindLevel`): a level whose texel is wider than the
 * blades' sway under the wind sees no motion, and is drawn once in the mean pose under the
 * wind's mean — the static layer, cached, never staled by the wind —; the finer levels, where the
 * sway spans texels, are drawn at every image with the wind and the push — the dynamic layer —,
 * `grassWindShadowLevelBias` levels finer than the sway alone would ask (a sway under `2^bias`
 * texels is let go), and never past `BLADE_SHADOW_WIND_SHARE` of the shadow's distance.
 */

/** The share of the blades' shadow distance their shadows move with the wind out to, at most: 10 m
 *  of the default 30. */
export const BLADE_SHADOW_WIND_SHARE = 1 / 3
/** How far, in the outer radii of the last level the wind moves, the box the blades stale the
 *  dynamic layer by reaches from the eye (`bladeShadowWindBox`): that level's ring, its pages read a
 *  little past it. */
export const BLADE_SHADOW_WIND_BOX = 1.25
/** No level: the blades cast into none (`bladeShadowLast`), or the wind moves none
 *  (`bladeShadowWindLevel`). */
export const BLADE_SHADOW_NO_LEVEL = -1

/** A sun clipmap level's outer radius, in metres: `2^(l+1)` centimetres. */
export const shadowLevelRadius = (level: number) => 2 ** (level + 1) / PAGED_SHADOW_CM_PER_UNIT
/** A sun clipmap level's texel, in metres: its four radii over its texels. */
export const shadowLevelTexel = (level: number) =>
  (4 * shadowLevelRadius(level)) / PAGED_SHADOW_LEVEL0_TEXELS

/** The level a pixel `metres` from the eye reads: `⌊log2⌋` of its centimetres;
 *  `BLADE_SHADOW_NO_LEVEL` at no distance. */
export function shadowLevelOf(metres: number) {
  const cm = metres * PAGED_SHADOW_CM_PER_UNIT
  return cm >= 1 ? Math.floor(Math.log2(cm)) : BLADE_SHADOW_NO_LEVEL
}

/** The last level a variety's blades cast into: the one holding its shadow's `distance` (metres,
 *  the world's scale `grassShadowDistanceScale` in it); none where the variety casts no shadow, or
 *  at a distance of 0. */
export const bladeShadowLast = (castShadow: boolean, distance: number) =>
  castShadow ? shadowLevelOf(distance) : BLADE_SHADOW_NO_LEVEL

/** What the wind's share of a blade's sway reads of the world's wind: its speed between gusts and
 *  the share of it a gust adds (`world.wind`). */
export interface BladeShadowWind {
  readonly speed: number
  readonly gustStrength: number
}

/** How far a variety's tallest and softest blade's tip strays, in metres, about its pose under the
 *  wind's mean `speed`: the tilt it takes (`bladeTilt`: a quarter turn times its give times
 *  `V / (V + BLADE_WIND_HALF)`) at the most a gust and the swirls raise the wind to, and at the
 *  least the swirls lower it to, the wider of the two from the mean's, along its arc. */
export function bladeSway(wind: BladeShadowWind, height: number, stiffness: number) {
  const speed = Math.max(0, wind.speed)
  if (!(speed > 0 && height > 0)) return 0
  const give = 1 / (1 + 2 * stiffness * 0.7)
  const most = speed * (1 + Math.max(0, wind.gustStrength)) * (1 + WIND_SWIRL),
    least = speed * (1 - WIND_SWIRL)
  const mean = swayTilt(give, speed)
  return height * HALF_PI * Math.max(swayTilt(give, most) - mean, mean - swayTilt(give, least))
}

/** A blade's tilt of give `give` under a wind of `v`, over a quarter turn: no closure made per
 *  image. */
const swayTilt = (give: number, v: number) => (give * v) / (v + BLADE_WIND_HALF)

/**
 * The first level the wind leaves still — every level from it on drawn in the mean pose, cached —
 * for a variety casting up to level `last`, whose blades sway `sway` metres (`bladeSway`):
 * `bias` levels finer than the first whose texel spans the sway, never past the level holding
 * `BLADE_SHADOW_WIND_SHARE` of the shadow's distance `distance` (metres, the world's scale in it),
 * past `last` no further. A push under way (`pushing`) moves the blades out to that share whatever
 * the wind. `BLADE_SHADOW_NO_LEVEL` where nothing moves: every level still.
 */
export function bladeShadowWindLevel(
  last: number,
  sway: number,
  pushing: boolean,
  distance: number,
  bias: number,
) {
  if (last < 0) return BLADE_SHADOW_NO_LEVEL
  const share = shadowLevelOf(distance * BLADE_SHADOW_WIND_SHARE) + 1
  let level = BLADE_SHADOW_NO_LEVEL
  if (sway > 0) level = Math.ceil(Math.log2(sway / shadowLevelTexel(0))) - bias
  if (pushing) level = Math.max(level, share)
  level = Math.min(level, share, last + 1)
  return level > 0 ? level : BLADE_SHADOW_NO_LEVEL
}

/** What a variety casts at an image: its last level and the first the wind leaves still. */
export interface BladeShadowPlan {
  last: number
  windLevel: number
}

/** The world's box of `half` metres about the eye `(x, z)` on the ground, from `low` to `high`:
 *  six values, its least corner then its most. */
function boxAbout(
  out: Float64Array,
  x: number,
  z: number,
  half: number,
  low: number,
  high: number,
) {
  out[0] = x - half
  out[1] = low
  out[2] = z - half
  out[3] = x + half
  out[4] = high
  out[5] = z + half
  return out
}

/** The half extent of the box the blades of `plan` stale the dynamic layer by about the eye at
 *  each image: the outer ring of the last level the wind moves, by `BLADE_SHADOW_WIND_BOX`; 0
 *  where the wind moves none. */
export const bladeShadowWindBox = (plan: BladeShadowPlan) =>
  plan.windLevel > 0 ? BLADE_SHADOW_WIND_BOX * shadowLevelRadius(plan.windLevel - 1) : 0

/** The half extent the pages of every level up to `last` lie within about the eye: the level's
 *  two radii, and the reach of a blade's shadow past it. */
export const bladeShadowReach = (last: number, reach: number) =>
  last < 0 ? 0 : 2 * shadowLevelRadius(last) + reach

/** The engine's shadow changes (`sdk-core/src/scene/light/shadow/changes.ts`), as the blades tell
 *  them: a world box, the moving casters' layer alone where `movingOnly`. */
export interface BladeShadowChanges {
  worldChanged(lo: ArrayLike<number>, hi: ArrayLike<number>, movingOnly?: boolean): void
}

/**
 * What a variety's shadows told the maps, for one view: the plan and the words they were drawn
 * from (`key`, the seeding's and the raster's uniforms and the wind's mean), and the box their
 * pages lay within. Made once a variety and a view, filled in place.
 */
export interface BladeShadowFollow {
  readonly plan: BladeShadowPlan
  readonly key: Float64Array
  /** The half extent its last pages lay within (`bladeShadowReach`); 0 before any. */
  reach: number
  /** The box declared, rewritten in place. */
  readonly box: Float64Array
  /** Its lowest and highest corners, views of `box` made once: what the maps are told. */
  readonly lo: Float64Array
  readonly hi: Float64Array
}

/** A follow of `words` words of key, its plan drawing nothing yet. */
export function createBladeShadowFollow(words: number): BladeShadowFollow {
  const box = new Float64Array(6)
  return {
    plan: { last: BLADE_SHADOW_NO_LEVEL, windLevel: BLADE_SHADOW_NO_LEVEL },
    key: new Float64Array(words).fill(NaN),
    reach: 0,
    box,
    lo: box.subarray(0, 3),
    hi: box.subarray(3, 6),
  }
}

/** What a variety's image of shadows is told from: the eye in the world, the world's ground under
 *  the pages from `low` to `high` metres (its tallest blade in it), the variety's blades' reach,
 *  and its key at this image (`BladeShadowFollow.key`'s words). */
export interface BladeShadowImage {
  readonly eye: ArrayLike<number>
  readonly low: number
  readonly high: number
  readonly reach: number
  readonly key: ArrayLike<number>
}

/**
 * The changes a variety's shadows tell the maps at an image, `plan` its plan for it: where its
 * key or its last level moved — a change of the variety, its density, the wind's mean, a cast
 * turned on or off —, the static layer of every page its shadows lay in, then or now, drawn again
 * once (a box over both reaches); where the levels the wind moves alone changed, the static layer
 * of those levels' pages alone; and, while the wind moves a level, the
 * dynamic layer of the pages about the eye (`bladeShadowWindBox`), drawn at every image. Nothing
 * where nothing moved and nothing sways: a still meadow costs its shadows nothing. Allocates
 * nothing.
 */
export function followBladeShadows(
  follow: BladeShadowFollow,
  plan: BladeShadowPlan,
  image: BladeShadowImage,
  changes: BladeShadowChanges,
) {
  const { key, box } = follow
  let moved = plan.last !== follow.plan.last
  for (let k = 0; k < key.length; k++)
    if (key[k] !== image.key[k]) {
      moved = true
      key[k] = image.key[k]!
    }
  const reach = bladeShadowReach(plan.last, image.reach)
  const x = image.eye[0]!,
    z = image.eye[2]!
  // The blades changed: every page they lay in. The wind's levels alone changed: the pages of the
  // levels that moved from one layer to the other, finer than the finer of the two.
  let half = moved ? Math.max(reach, follow.reach) : 0
  const windLevel = Math.max(plan.windLevel, follow.plan.windLevel)
  if (!moved && plan.windLevel !== follow.plan.windLevel && windLevel > 0)
    half = 2 * shadowLevelRadius(windLevel - 1) + image.reach
  if (half > 0) {
    boxAbout(box, x, z, half, image.low, image.high)
    changes.worldChanged(follow.lo, follow.hi, false)
  }
  follow.plan.last = plan.last
  follow.plan.windLevel = plan.windLevel
  follow.reach = reach
  const wind = bladeShadowWindBox(plan)
  if (wind > 0) {
    boxAbout(box, x, z, wind, image.low, image.high)
    changes.worldChanged(follow.lo, follow.hi, true)
  }
}

/** A variety's shadows gone — its grass ended, its view let go —: the static layer of the pages
 *  they lay in about `eye` drawn again without them, from `low` to `high`. */
export function forgetBladeShadows(
  follow: BladeShadowFollow,
  eye: ArrayLike<number>,
  low: number,
  high: number,
  changes: BladeShadowChanges,
) {
  if (follow.reach > 0) {
    boxAbout(follow.box, eye[0]!, eye[2]!, follow.reach, low, high)
    changes.worldChanged(follow.lo, follow.hi, false)
  }
  follow.reach = 0
  follow.plan.last = follow.plan.windLevel = BLADE_SHADOW_NO_LEVEL
  follow.key.fill(NaN)
}
