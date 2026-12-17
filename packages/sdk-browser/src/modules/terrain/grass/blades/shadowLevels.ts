import { clampLowWins } from '../../../../../../math/src/scalar/reals.ts'
import {
  PAGED_SHADOW_CM_PER_UNIT,
  PAGED_SHADOW_LEVEL0_TEXELS,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { pagedShadowClipmapLevelRadiusCm } from '../../../shadows/pagedShadow/engine.ts'
import { HALF_PI, TAU } from '../../../../../../math/src/constants.ts'
import { WIND_SWIRL } from '../../../../scene/wind/windWgsl.ts'
import { BLADE_WIND_HALF } from './bladeWgsl.ts'

/**
 * THE LEVELS OF THE SUNS' CLIPMAPS THE BLADES CAST INTO, and the changes they tell the shadow
 * maps (`shadowPass.ts` draws them): the processor's half of the blades' shadows.
 *
 * A sun's clipmap level `l` is a map `4 · 2^(l+1)` centimetres across (`../../../shadows/pagedShadow/
 * clipmap.ts`), `PAGED_SHADOW_LEVEL0_TEXELS` texels a side: a pixel `d` centimetres from the
 * clipmaps' origin reads level `⌊log2 d + b⌋`, `b` the map's resolution bias — about 2 at 1080p. The blades cast into every level up to the one that holds their
 * shadow's distance (`bladeShadowLast`): their shadows reach that level's outer ring, between the
 * distance and twice it, and stop at a level's edge, which moves with the eye as the levels do —
 * a page of a level, once drawn, holds the same blades whatever the eye, so a cached page never
 * disagrees with one drawn later. Past it the contact shadows and the ambient occlusion take over.
 *
 * The wind is cut by level too (`bladeShadowWindLevel`): a level whose texel is wider than the
 * blades' sway under the wind sees no motion, and is drawn once in the mean pose under the
 * wind's mean — the static layer, cached, never staled by the wind —; the finer levels, where the
 * sway spans texels, are drawn at every image with the wind — the dynamic layer —,
 * `grassWindShadowLevelBias` levels finer than the sway alone would ask (a sway under `2^bias`
 * texels is let go), and never past `BLADE_SHADOW_WIND_SHARE` of the shadow's distance. A push
 * moves the levels out to that share (`BladeShadowPlan.pushLevel`) in the pages the blades it bends
 * cast into alone (`bladeShadowBent`): the rest of the meadow keeps its cache.
 */

/** The share of the blades' shadow distance their shadows move with the wind out to, at most: 10 m
 *  of the default 30. */
export const BLADE_SHADOW_WIND_SHARE = 1 / 3
/** How far, in the outer radii of the last level the wind moves, the light's cylinder the blades
 *  stale the dynamic layer by reaches from the clipmaps' origin (`bladeShadowWindBox`): that
 *  level's ring, its pages read a little past it. */
const BLADE_SHADOW_WIND_BOX = 1.25
/** No level: the blades cast into none (`bladeShadowLast`), or the wind moves none
 *  (`bladeShadowWindLevel`). */
export const BLADE_SHADOW_NO_LEVEL = -1

/** @internal A sun clipmap level's outer radius, in metres: `2^(l+1)` centimetres
 *  (`pagedShadowClipmapLevelRadiusCm`). */
export const shadowLevelRadius = (level: number) =>
  pagedShadowClipmapLevelRadiusCm(level) / PAGED_SHADOW_CM_PER_UNIT
/** @internal A sun clipmap level's texel, in metres: its four radii over its texels. */
export const shadowLevelTexel = (level: number) =>
  (4 * shadowLevelRadius(level)) / PAGED_SHADOW_LEVEL0_TEXELS

/** The level a pixel `metres` from the clipmaps' origin reads under the resolution bias `bias`
 *  (the map's `levelBias`): `⌊log2 + bias⌋` of its centimetres, as the maps sample
 *  (`pagedShadowSampledLevel`); `BLADE_SHADOW_NO_LEVEL` at no distance. TypeScript twin of
 *  `bladeShadowLevelAt`.
 *  @internal */
export function shadowLevelOf(metres: number, bias = 0) {
  const cm = metres * PAGED_SHADOW_CM_PER_UNIT
  return cm >= 1 ? Math.floor(Math.log2(cm) + bias) : BLADE_SHADOW_NO_LEVEL
}

/** The last level a variety's blades cast into: the one holding its shadow's `distance` (metres,
 *  the world's scale `grassShadowDistanceScale` in it) under the resolution bias `bias`; none where
 *  the variety casts no shadow, or at a distance of 0.
 *  @internal */
export function bladeShadowLast(castShadow: boolean, distance: number, bias = 0) {
  helperAsk.castShadow = castShadow
  helperAsk.distance = distance
  helperAsk.levelBias = bias
  lastOf(helperPlan, helperAsk)
  return helperPlan.last
}

/** The most the maps' resolution bias may be over the suns' clipmaps `suns` (their first `count`),
 *  as the processor bounds the levels with: each map's own may part from its clipmap's (the
 *  compute throttle's), so the largest is raised to the next whole level and one more. 0 with no
 *  sun planned yet. */
export function bladeShadowBiasOf(suns: readonly BladeShadowSun[], count: number) {
  let most = -Infinity
  for (let k = 0; k < count; k++) most = Math.max(most, suns[k]!.levelBias)
  return count ? Math.ceil(most) + 1 : 0
}

/** The steps the wind the still pose leans under is held to (`bladeShadowStillWind`): half a metre
 *  a second, and a sixty-fourth of a turn. */
const BLADE_SHADOW_STILL_STEP = 0.5,
  BLADE_SHADOW_STILL_TURNS = 64

/**
 * The wind the still pose leans under, into `out` (x and z, metres a second): the wind's mean
 * `speed` and its way in degrees (`direction`, `world.wind`) held to their steps (`BLADE_SHADOW_STILL_STEP`,
 * `BLADE_SHADOW_STILL_TURNS`), so a script that turns the wind a little at each image never draws
 * the static layer again, and a page drawn later leans as one drawn before. Answers the step of the
 * speed and of the way, what the static layer is keyed by.
 */
export function bladeShadowStillWind(
  out: Float64Array,
  wind: { readonly speed: number; readonly direction: number },
) {
  const speed = wind.speed,
    degrees = wind.direction
  const steps = Math.round(Math.max(0, speed) / BLADE_SHADOW_STILL_STEP),
    turns =
      ((Math.round((degrees / 360) * BLADE_SHADOW_STILL_TURNS) % BLADE_SHADOW_STILL_TURNS) +
        BLADE_SHADOW_STILL_TURNS) %
      BLADE_SHADOW_STILL_TURNS
  const v = steps * BLADE_SHADOW_STILL_STEP,
    angle = (turns / BLADE_SHADOW_STILL_TURNS) * TAU
  out[0] = steps ? Math.cos(angle) * v : 0
  out[1] = steps ? Math.sin(angle) * v : 0
  return steps * BLADE_SHADOW_STILL_TURNS + (steps ? turns : 0)
}

/** What the wind's share of a blade's sway reads of the world's wind: its speed between gusts and
 *  the share of it a gust adds (`world.wind`). */
export interface BladeShadowWind {
  readonly speed: number
  readonly gustStrength: number
}

/** How far a variety's tallest and softest blade's tip strays, in metres, about its pose under the
 *  wind's mean `speed`: the tilt it takes (`bladeTilt`: a quarter turn times its give times
 *  `V / (V + BLADE_WIND_HALF)`) at the most a gust and the swirls raise the wind to, and at the
 *  least the swirls lower it to, the wider of the two from the mean's, along its arc.
 *  @internal */
export function bladeSway(wind: BladeShadowWind, height: number, stiffness: number) {
  helperAsk.height = height
  helperAsk.stiffness = stiffness
  swayOf(helperAsk, wind)
  return helperAsk.sway
}

/**
 * The first level the wind leaves still — every level from it on drawn in the mean pose, cached —
 * for a variety casting up to level `last`, whose blades sway `sway` metres (`bladeSway`):
 * `bias` levels finer than the first whose texel spans the sway, never past the level holding
 * `BLADE_SHADOW_WIND_SHARE` of the shadow's distance `distance` (metres, the world's scale in it)
 * under the maps' resolution bias `levelBias`, past `last` no further. A push under way (`pushing`) moves the blades out to that share whatever
 * the wind (`BladeShadowPlan.pushLevel`), where the blades it bends cast alone. `BLADE_SHADOW_NO_LEVEL` where nothing moves: every level still.
 *  @internal */
export function bladeShadowWindLevel(
  last: number,
  sway: number,
  pushing: boolean,
  distance: number,
  bias: number,
  levelBias = 0,
) {
  helperPlan.last = last
  helperAsk.sway = sway
  helperAsk.pushing = pushing
  helperAsk.distance = distance
  helperAsk.bias = bias
  helperAsk.levelBias = levelBias
  windLevelOf(helperPlan, helperAsk)
  pushLevelOf(helperPlan, helperAsk)
  return pushing ? helperPlan.pushLevel! : helperPlan.windLevel
}
/** What a variety casts at an image: its last level, the first the wind leaves still, and the
 *  first a push leaves still — the levels it moves where it bends blades alone
 *  (`bladeShadowBent`), never every page of them. */
export interface BladeShadowPlan {
  last: number
  windLevel: number
  pushLevel?: number
}

/** What a variety's plan is read from at an image (`planBladeShadow`), written in place. */
export interface BladeShadowAsk {
  castShadow: boolean
  /** The shadow's distance in the world's metres, the world's scale in it. */
  distance: number
  /** The bound of the maps' resolution bias (`bladeShadowBiasOf`). */
  levelBias: number
  /** `grassWindShadowLevelBias`. */
  bias: number
  /** Whether the wind moves no blade, and whether a push moves them. */
  still: boolean
  pushing: boolean
  /** Its tallest blade's height and its stiffness, and its tip's sway worked from them. */
  height: number
  stiffness: number
  sway: number
}

/**
 * `plan` written from `ask` under `wind`: the last level the variety casts into (`lastOf`), its
 * blades' sway (`swayOf`, into `ask.sway`, none where still) and the first level the wind leaves
 * still (`windLevelOf`). Every number read from the records, none handed between its steps: a
 * double handed to a call the optimiser leaves in place is boxed, and so is one it returns — at
 * each image; the small level (`shadowLevelOf`) is inlined, its numbers never boxed
 * (`bladesFrameAlloc.test.ts`).
 */
export function planBladeShadow(plan: BladeShadowPlan, ask: BladeShadowAsk, wind: BladeShadowWind) {
  lastOf(plan, ask)
  if (ask.still) ask.sway = 0
  else swayOf(ask, wind)
  windLevelOf(plan, ask)
  pushLevelOf(plan, ask)
}

/** The last level `ask`'s variety casts into, into `plan.last`: the one holding its distance under
 *  the maps' bias (`shadowLevelOf`); none where it casts none. */
function lastOf(plan: BladeShadowPlan, ask: BladeShadowAsk) {
  plan.last = ask.castShadow ? shadowLevelOf(ask.distance, ask.levelBias) : BLADE_SHADOW_NO_LEVEL
}

/** How far `ask`'s tallest and softest blade's tip strays about its pose under the wind's mean,
 *  into `ask.sway` (`bladeSway`). */
function swayOf(ask: BladeShadowAsk, wind: BladeShadowWind) {
  const speed = Math.max(0, wind.speed),
    height = ask.height
  if (!(speed > 0 && height > 0)) {
    ask.sway = 0
    return
  }
  const give = 1 / (1 + 2 * ask.stiffness * 0.7)
  const most = speed * (1 + Math.max(0, wind.gustStrength)) * (1 + WIND_SWIRL),
    least = speed * (1 - WIND_SWIRL)
  // A blade's tilt of give `give` under a wind of `v`, over a quarter turn: `give · v / (v + half)`.
  const mean = (give * speed) / (speed + BLADE_WIND_HALF),
    up = (give * most) / (most + BLADE_WIND_HALF),
    down = (give * least) / (least + BLADE_WIND_HALF)
  ask.sway = height * HALF_PI * Math.max(up - mean, mean - down)
}

/** The first level the wind leaves still for `plan.last` and `ask.sway`, into `plan.windLevel`
 *  (`bladeShadowWindLevel`): every page of the levels finer moves. */
function windLevelOf(plan: BladeShadowPlan, ask: BladeShadowAsk) {
  const last = plan.last
  let level = BLADE_SHADOW_NO_LEVEL
  if (last >= 0) {
    const share = shadowLevelOf(ask.distance * BLADE_SHADOW_WIND_SHARE, ask.levelBias) + 1
    const sway = ask.sway
    if (sway > 0) level = Math.ceil(Math.log2(sway / shadowLevelTexel(0))) - ask.bias
    level = Math.min(level, share, last + 1)
  }
  plan.windLevel = level > 0 ? level : BLADE_SHADOW_NO_LEVEL
}

/** The first level a push under way (`ask.pushing`) leaves still, into `plan.pushLevel`: out to
 *  the share of the distance whatever the wind, past `last` no further, the wind's own where it
 *  moves more; none where no push bends a blade. The pages of the levels finer move where the
 *  blades it bends cast alone (`bladeShadowBent`). */
function pushLevelOf(plan: BladeShadowPlan, ask: BladeShadowAsk) {
  const last = plan.last
  let level = BLADE_SHADOW_NO_LEVEL
  if (ask.pushing && last >= 0)
    level = clampLowWins(
      shadowLevelOf(ask.distance * BLADE_SHADOW_WIND_SHARE, ask.levelBias) + 1,
      plan.windLevel,
      last + 1,
    )
  plan.pushLevel = level > 0 ? level : BLADE_SHADOW_NO_LEVEL
}

/** The helpers' own records (`bladeShadowLast`, `bladeSway`, `bladeShadowWindLevel`): the frame's
 *  are its own. */
const helperAsk: BladeShadowAsk = {
  ...{ castShadow: true, distance: 0, levelBias: 0, bias: 0 },
  ...{ still: false, pushing: false, height: 0, stiffness: 0, sway: 0 },
}
const helperPlan: BladeShadowPlan = {
  last: BLADE_SHADOW_NO_LEVEL,
  windLevel: BLADE_SHADOW_NO_LEVEL,
  pushLevel: BLADE_SHADOW_NO_LEVEL,
}

/**
 * The levels a map of resolution bias `bias` takes the blades in: its last — the variety's
 * `lastLevel` bound, the one holding `distance` under the map's own bias —, and the first the wind
 * leaves still — `windLevel` bound, past neither the share of the distance nor the last, -1 for
 * none. TypeScript twin of `bladeShadowLevels`.
 *  @internal */
export function bladeShadowLevels(
  distance: number,
  bias: number,
  windLevel: number,
  lastLevel: number,
): [number, number] {
  const last = Math.min(lastLevel, shadowLevelOf(distance, bias))
  if (last < 0) return [BLADE_SHADOW_NO_LEVEL, BLADE_SHADOW_NO_LEVEL]
  const wind = Math.min(
    windLevel,
    shadowLevelOf(distance * BLADE_SHADOW_WIND_SHARE, bias) + 1,
    last + 1,
  )
  return [last, wind > 0 ? wind : BLADE_SHADOW_NO_LEVEL]
}

/** A sun's clipmaps as the blades tell their changes by them: their origin in the world, the way
 *  their light travels (unit) and their resolution bias (`pagedShadowViewSuns`). */
export interface BladeShadowSun {
  readonly originWorld: ArrayLike<number>
  readonly lightDirection: ArrayLike<number>
  readonly levelBias: number
}

/**
 * Into `out` (six values, its least corner then its most), the world's box of the ground from
 * `low` to `high` metres whose points lie within `radius` metres of the light's line through
 * `sun`'s origin — what its clipmaps' windows of that radius see —, held to the terrain's
 * `extent` (`[x0, z0, x1, z1]`, the world's): the line's cylinder cut at both heights, each cut an
 * ellipse `radius · √(1 + (d.x / d.y)²)` across along x and so along z about where the line meets
 * it. A sun low over the ground sees far along its way: the box stretches toward it, never past
 * the terrain; a sun along the ground, the whole terrain. Whether it holds any of it.
 *  @internal */
export function bladeShadowLightBox(
  out: Float64Array,
  sun: BladeShadowSun,
  radius: number,
  low: number,
  high: number,
  extent: ArrayLike<number>,
) {
  return lightBox(out, sun, { radius, low, high, extent })
}

/** The cylinder a box is told of (`lightBox`): its radius, its heights, the terrain's extent. */
export type BladeShadowCylinder = {
  radius: number
  low: number
  high: number
  extent: ArrayLike<number>
}

/** `bladeShadowLightBox` of the cylinder `at`: a double handed to a call the optimiser leaves in
 *  place is boxed, at each image — its fields are read in place. */
function lightBox(out: Float64Array, sun: BladeShadowSun, at: BladeShadowCylinder) {
  const { radius, low, high, extent } = at
  const o = sun.originWorld,
    d = sun.lightDirection
  const dx = d[0]!,
    dy = d[1]!,
    dz = d[2]!
  let x0 = extent[0]!,
    z0 = extent[1]!,
    x1 = extent[2]!,
    z1 = extent[3]!
  if (Math.abs(dy) > 1e-6) {
    const tl = (low - o[1]!) / dy,
      th = (high - o[1]!) / dy
    const rx = dx / dy,
      rz = dz / dy
    // Two terms alone, no rest argument a call makes (`Math.hypot`'s).
    const ex = radius * Math.sqrt(1 + rx * rx),
      ez = radius * Math.sqrt(1 + rz * rz)
    const xl = o[0]! + tl * dx,
      xh = o[0]! + th * dx,
      zl = o[2]! + tl * dz,
      zh = o[2]! + th * dz
    x0 = Math.max(x0, Math.min(xl, xh) - ex)
    x1 = Math.min(x1, Math.max(xl, xh) + ex)
    z0 = Math.max(z0, Math.min(zl, zh) - ez)
    z1 = Math.min(z1, Math.max(zl, zh) + ez)
  }
  out[0] = x0
  out[1] = low
  out[2] = z0
  out[3] = x1
  out[4] = high
  out[5] = z1
  return x0 <= x1 && z0 <= z1 && low <= high
}

/** `bladeShadowLightBox` of the cylinder `at`, read in place: what a frame calls at each image. */
export const bladeShadowCylinderBox = lightBox

/** The radius of the light's cylinder the blades of `plan` stale the dynamic layer by about the
 *  clipmaps' origin at each image: the outer ring of the last level the wind moves, by
 *  `BLADE_SHADOW_WIND_BOX`; 0 where the wind moves none.
 *  @internal */
export const bladeShadowWindBox = (plan: BladeShadowPlan) =>
  plan.windLevel > 0 ? BLADE_SHADOW_WIND_BOX * shadowLevelRadius(plan.windLevel - 1) : 0

/** The radius of the light's cylinder the pages of every level up to `last` lie within about the
 *  clipmaps' origin: the corner of the level's window (two radii a side), half a radius more for
 *  its snap, and the reach of a blade's shadow past it. */
export const bladeShadowReach = (last: number, reach: number) =>
  last < 0 ? 0 : 2.5 * Math.SQRT2 * shadowLevelRadius(last) + reach

/** The engine's shadow changes (`sdk-core/src/scene/light/shadow/changes.ts`), as the blades tell
 *  them: a world box, the moving casters' layer alone where `movingOnly`. */
export interface BladeShadowChanges {
  worldChanged(lo: ArrayLike<number>, hi: ArrayLike<number>, movingOnly?: boolean): void
}

/**
 * What a variety's shadows told the maps, for one view: the plan and the words they were drawn
 * from (`key`, the seeding's and the raster's uniforms and the wind's mean), and the cylinder their
 * pages lay within. Made once a variety and a view, filled in place.
 */
export interface BladeShadowFollow {
  readonly plan: BladeShadowPlan
  readonly key: Float64Array
  /** The radius its last pages lay within (`bladeShadowReach`); 0 before any. */
  reach: number
  /** The box declared, rewritten in place, and the cylinder it is told of (`lightBox`). */
  readonly box: Float64Array
  readonly told: BladeShadowCylinder
  /** Its lowest and highest corners, views of `box` made once: what the maps are told. */
  readonly lo: Float64Array
  readonly hi: Float64Array
  /** The ground it last told the maps of — the terrain's extent in the world, `[x0, z0, x1, z1]`,
   *  then its lowest and highest —, and the span of it and the image's where the two meet
   *  (`spanOf`): a terrain moved draws again the pages over the ground it left as over the one it
   *  came to, each apart where they lie apart (`tellGround`). */
  readonly ground: Float64Array
  readonly span: Float64Array
}

/** A follow of `words` words of key, its plan drawing nothing yet. */
export function createBladeShadowFollow(words: number): BladeShadowFollow {
  const box = new Float64Array(6)
  return {
    plan: { last: BLADE_SHADOW_NO_LEVEL, windLevel: BLADE_SHADOW_NO_LEVEL },
    key: new Float64Array(words).fill(NaN),
    reach: 0,
    box,
    told: { radius: 0, low: 0, high: 0, extent: box },
    lo: box.subarray(0, 3),
    hi: box.subarray(3, 6),
    ground: Float64Array.from([Infinity, Infinity, -Infinity, -Infinity, Infinity, -Infinity]),
    span: new Float64Array(4),
  }
}

/** What a variety's image of shadows is told from: the suns' clipmaps the view planned (`suns`,
 *  their first `sunCount`), the world's ground under the pages from `low` to `high` metres (its
 *  tallest blade in it), the terrain's extent in the world (`[x0, z0, x1, z1]`), the variety's
 *  blades' reach, and its key at this image (`BladeShadowFollow.key`'s words). */
export interface BladeShadowImage {
  readonly suns: readonly BladeShadowSun[]
  readonly sunCount: number
  readonly low: number
  readonly high: number
  readonly extent: ArrayLike<number>
  readonly reach: number
  readonly key: ArrayLike<number>
}

/** The box about each sun of `image` of `follow.told.radius` metres told the maps: their static layer, or their
 *  moving casters' alone where `moving`. */
function tellAbout(
  follow: BladeShadowFollow,
  image: BladeShadowImage,
  moving: boolean,
  changes: BladeShadowChanges,
) {
  const told = follow.told
  told.low = image.low
  told.high = image.high
  told.extent = image.extent
  tellTold(follow, image, moving, changes)
}

/** The box about each sun of `image` of the cylinder `follow.told` told the maps. */
function tellTold(
  follow: BladeShadowFollow,
  image: BladeShadowImage,
  moving: boolean,
  changes: BladeShadowChanges,
) {
  for (let k = 0; k < image.sunCount; k++)
    if (lightBox(follow.box, image.suns[k]!, follow.told))
      changes.worldChanged(follow.lo, follow.hi, moving)
  // The image's extent named no more.
  follow.told.extent = follow.box
}

/** The ground `follow` last told the maps of joined to `image`'s, into its cylinder
 *  (`follow.told`, its extent `follow.span`); then `image`'s kept as the last. */
function spanOf(follow: BladeShadowFollow, image: BladeShadowImage) {
  const { ground, span, told } = follow,
    e = image.extent
  span[0] = Math.min(ground[0]!, e[0]!)
  span[1] = Math.min(ground[1]!, e[1]!)
  span[2] = Math.max(ground[2]!, e[2]!)
  span[3] = Math.max(ground[3]!, e[3]!)
  told.low = Math.min(ground[4]!, image.low)
  told.high = Math.max(ground[5]!, image.high)
  told.extent = span
}

/** Whether the ground last told `ground` (none yet: `x0 > x1`) and the extent `e` share none. */
const groundApart = (ground: Float64Array, e: ArrayLike<number>) =>
  ground[0]! <= ground[2]! &&
  (ground[0]! > e[2]! || e[0]! > ground[2]! || ground[1]! > e[3]! || e[1]! > ground[3]!)

/** The ground `follow` last told the maps of told again alone, into its cylinder (`follow.told`). */
function tellGround(
  follow: BladeShadowFollow,
  image: BladeShadowImage,
  changes: BladeShadowChanges,
) {
  const { ground, told } = follow
  told.low = ground[4]!
  told.high = ground[5]!
  told.extent = ground
  tellTold(follow, image, false, changes)
}

/** `image`'s ground kept as the last `follow` told the maps of. */
function keepGround(follow: BladeShadowFollow, image: BladeShadowImage) {
  const { ground } = follow,
    e = image.extent
  for (let k = 0; k < 4; k++) ground[k] = e[k]!
  ground[4] = image.low
  ground[5] = image.high
}

/**
 * The changes a variety's shadows tell the maps at an image, `plan` its plan for it, each about the
 * clipmaps' origin of each sun along its light (`bladeShadowLightBox`): where its key or its last
 * level moved — a change of the variety, its density, the wind's mean, a cast turned on or off —,
 * the static layer of every page its shadows lay in, then or now, drawn again once (a cylinder over
 * both reaches); where the levels the wind moves alone changed, the static layer of those levels'
 * pages alone; and, while the wind moves a level, the dynamic layer of the pages about the origin
 * (`bladeShadowWindBox`), drawn at every image. Nothing where nothing moved and nothing sways: a
 * still meadow costs its shadows nothing. Allocates nothing.
 */
export function followBladeShadows(
  follow: BladeShadowFollow,
  plan: BladeShadowPlan,
  image: BladeShadowImage,
  changes: BladeShadowChanges,
) {
  const { key } = follow
  let moved = plan.last !== follow.plan.last
  for (let k = 0; k < key.length; k++)
    if (key[k] !== image.key[k]) {
      moved = true
      key[k] = image.key[k]!
    }
  const reach = bladeShadowReach(plan.last, image.reach)
  // The blades changed: every page they lay in. The wind's levels alone changed: the pages of the
  // levels that moved from one layer to the other, finer than the finer of the two.
  let radius = moved ? Math.max(reach, follow.reach) : 0
  const windLevel = Math.max(plan.windLevel, follow.plan.windLevel)
  if (!moved && plan.windLevel !== follow.plan.windLevel && windLevel > 0)
    radius = bladeShadowReach(windLevel - 1, image.reach)
  follow.told.radius = radius
  if (radius > 0) {
    // Over the ground told before and now: a terrain moved draws again where it lay as where it
    // lies — apart where the two lie apart, never the ground between them.
    if (groundApart(follow.ground, image.extent)) {
      tellGround(follow, image, changes)
      tellAbout(follow, image, false, changes)
    } else {
      spanOf(follow, image)
      tellTold(follow, image, false, changes)
    }
  }
  keepGround(follow, image)
  follow.plan.last = plan.last
  follow.plan.windLevel = plan.windLevel
  follow.reach = reach
  const wind = (follow.told.radius = bladeShadowWindBox(plan))
  if (wind > 0) {
    follow.told.radius += image.reach
    tellAbout(follow, image, true, changes)
  }
}

/** A variety's shadows gone — its grass ended, its view let go —: the static layer of the pages
 *  they lay in about each sun of `image` drawn again without them. */
export function forgetBladeShadows(
  follow: BladeShadowFollow,
  image: BladeShadowImage,
  changes: BladeShadowChanges,
) {
  follow.told.radius = follow.reach
  if (follow.reach > 0) tellAbout(follow, image, false, changes)
  follow.reach = 0
  follow.plan.last = follow.plan.windLevel = BLADE_SHADOW_NO_LEVEL
  follow.key.fill(NaN)
}
