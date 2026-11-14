import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { LIGHT_SHADOW_RULES } from '../../../../../sdk-core/src/contracts/lightShadowOptions.ts'
import { VSM_CM_PER_UNIT } from '../vsm/constants.ts'

/**
 * THE CASCADES OF A SUN'S CLASSIC SHADOW (`shadowVirtualEnable` off): where each cascade of the view's depth begins and ends, and how far it fades into the
 * next. All lengths are centimetres, the unit of the shadow settings (`VSM_CM_PER_UNIT` brings a scene's own to it).
 *
 * The sun's own settings are its light's near levels (`shadowCascades`, `shadowCascadeExponent`,
 * `shadowCascadeTransition`, `shadowDistance`, `../../../../../sdk-core/src/contracts/
 * lightShadowOptions.ts`); by default four cascades, each 3 times as long as the one before, a
 * transition of a tenth of a cascade, a shadow distance of 400 metres.
 */

/** A record written in place by the reader that asks it at each image, which then makes nothing. */
export type Written<T> = { -readonly [K in keyof T]: T[K] }

/** What a sun says of its cascades. */
export interface SunCascadeSettings {
  /** The number of cascades the sun asks (`shadowCascades`). */
  readonly cascades: number
  /** How much longer each cascade is than the one before: 1 linear, 2 twice as long, …
   *  (`shadowCascadeExponent`). */
  readonly exponent: number
  /** The share of a cascade's length it fades into the next over (`shadowCascadeTransition`). */
  readonly transitionFraction: number
  /** The distance the shadow reaches, centimetres (`shadowDistance`). */
  readonly distance: number
  /** The share of the sun's shadow reach over the end of which its shadow fades out (`shadowDistanceFadeoutFraction`); absent, the default. */
  readonly fadeoutFraction?: number
  /** Where its distance-field cascade ends, centimetres, before the view's scale (`distanceFieldShadowDistance`); 0 or absent where
   *  `distanceFieldShadows` is off. */
  readonly fieldDistance?: number
}

/** The settings of a sun that sets none. */
export const DEFAULT_SUN_CASCADES: SunCascadeSettings = {
  cascades: LIGHT_SHADOW_RULES.shadowCascades.default,
  exponent: LIGHT_SHADOW_RULES.shadowCascadeExponent.default,
  transitionFraction: LIGHT_SHADOW_RULES.shadowCascadeTransition.default,
  distance: LIGHT_SHADOW_RULES.shadowDistance.default * VSM_CM_PER_UNIT,
  fadeoutFraction: LIGHT_SHADOW_RULES.shadowDistanceFadeoutFraction.default,
  fieldDistance: LIGHT_SHADOW_RULES.distanceFieldShadowDistance.default * VSM_CM_PER_UNIT,
}

/** What the view says of them (`shadowDistanceScale`, `shadowCsmMaxCascades`, `shadowCsmTransitionScale`). */
export interface ViewCascadeSettings {
  readonly distanceScale: number
  readonly maxCascades: number
  readonly transitionScale: number
  /** The view's near plane, centimetres. */
  readonly near: number
}

/** View settings to write a view's into (`viewCascadesOf`, `viewCascadesAt`). */
export const createViewCascades = (): Written<ViewCascadeSettings> => ({
  distanceScale: 0,
  maxCascades: 0,
  transitionScale: 0,
  near: 0,
})

/**
 * WHERE A SUN'S CLASSIC SHADOW FADES OUT (`shadowDistanceFadeoutFraction`), the reference's fade of the whole scene's dynamic shadow to its
 * static one — none here, so to the light unshadowed: over the last `fadeoutFraction` of the shadow's reach, the end of its cascades, or of
 * its distance-field cascade where the view draws one past them (`field.reach`, centimetres, its distance scaled by the view's; 0 for none).
 * The depth it starts at and the one it ends at, centimetres, into `into`; equal where it has none (a fraction of 0, or no reach). Handed the
 * reach in a record, the cascades' distance (`cascadeDistance`'s rule: there are cascades, so the view allows some) and the clamp worked
 * here — a number handed to or back from a call the optimiser leaves in place is boxed.
 */
export function shadowFadeoutOf(
  sun: SunCascadeSettings,
  view: ViewCascadeSettings,
  field: { readonly reach: number },
  into: [near: number, far: number],
): [near: number, far: number] {
  const cascades =
    cascadeCount(sun, view) > 0 ? sun.distance * Math.min(2, Math.max(0, view.distanceScale)) : 0
  const far = Math.max(cascades, field.reach)
  const fraction = Math.min(
    1,
    Math.max(0, sun.fadeoutFraction ?? LIGHT_SHADOW_RULES.shadowDistanceFadeoutFraction.default),
  )
  into[0] = far * (1 - fraction)
  into[1] = far
  return into
}

/** The distance the cascades reach: the sun's, scaled by the view's (0 to 2); 0 where the view allows no cascade. */
export const cascadeDistance = (sun: SunCascadeSettings, view: ViewCascadeSettings) =>
  !(view.maxCascades > 0) ? 0 : sun.distance * clamp(view.distanceScale, 0, 2)

/** How many cascades the sun is drawn in: its own count held to the view's, none where the distance is 0. A 32-bit integer, handed
 *  back as one: a count worked as a double would be boxed where the call is left in place. */
export const cascadeCount = (sun: SunCascadeSettings, view: ViewCascadeSettings) =>
  // `cascadeDistance(sun, view) > 0` and the clamp, worked here: a distance handed back from a call left in place is boxed.
  view.maxCascades > 0 && sun.distance * Math.min(2, Math.max(0, view.distanceScale)) > 0
    ? Math.min(Math.trunc(view.maxCascades), Math.max(0, Math.trunc(sun.cascades) || 0)) | 0
    : 0

/** The splits a cascade's range reads (`cascadeRange`): those of `index - 1`, `index` and `index + 1`, written by `writeSplits`. */
const splits = new Float64Array(3)

/**
 * Where splits `index - 1`, `index` and `index + 1` of the `count` cascades lie, into `splits`: 0 is the view's near plane, `count` the end of
 * the last cascade, a split the near plane carried toward the cascades' distance (`cascadeDistance`) by the share of the cascades' sizes before
 * it (`accumulatedScale`'s rule: each `exponent` times the one before; none before the first). Worked in this one loop, the three at once:
 * a distance or a share handed back from a call the optimiser leaves in place is boxed.
 */
function writeSplits(
  sun: SunCascadeSettings,
  view: ViewCascadeSettings,
  index: number,
  count: number,
) {
  const distance = !(view.maxCascades > 0)
    ? 0
    : sun.distance * Math.min(2, Math.max(0, view.distanceScale))
  let size = 1
  let total = 0
  let beforePrevious = 0
  let beforeAt = 0
  let beforeNext = 0
  for (let k = 0; k < count; k++, size *= sun.exponent) {
    if (k < index - 1) beforePrevious += size
    if (k < index) beforeAt += size
    if (k < index + 1) beforeNext += size
    total += size
  }
  const near = view.near
  splits[0] = near + (distance - near) * (index - 1 <= 0 ? 0 : beforePrevious / total)
  splits[1] = near + (distance - near) * (index <= 0 ? 0 : beforeAt / total)
  splits[2] = near + (distance - near) * (index + 1 <= 0 ? 0 : beforeNext / total)
}

/** One cascade: the depth range it covers, with the fade into the next added at its far end, and the plane that fade begins at. */
export interface CascadeRange {
  readonly near: number
  /** The far end, the fade included (but for the last cascade, whose fade lies inside its range). */
  readonly far: number
  /** The depth where the cascade's weight begins to fall to the next one's (the last cascade's, to nothing). */
  readonly fadePlane: number
  /** The length of the fade, past `fadePlane` up to `far`. */
  readonly fadeLength: number
  /** The length of the previous cascade's fade, which this one is the fade's other side of. */
  readonly nearFadeLength: number
}

/** A range to write a cascade's into (`cascadeRange`). */
export const createCascadeRange = (): Written<CascadeRange> => ({
  near: 0,
  far: 0,
  fadePlane: 0,
  fadeLength: 0,
  nearFadeLength: 0,
})

/** The range of cascade `index` (0 to `cascadeCount` − 1), written into `into`. */
export function cascadeRange(
  sun: SunCascadeSettings,
  view: ViewCascadeSettings,
  index: number,
  into: Written<CascadeRange> = createCascadeRange(),
): CascadeRange {
  const count = cascadeCount(sun, view)
  const transition = sun.transitionFraction * Math.min(2, Math.max(0, view.transitionScale))
  writeSplits(sun, view, index, count)
  const near = splits[1]!
  let far = splits[2]!
  let fadePlane = far
  const fadeLength = (far - near) * transition
  if (index < count - 1) far += fadeLength
  // The last cascade fades to nothing: its fade plane moves in, its range does not grow.
  else fadePlane -= fadeLength
  const before = index >= 1 ? (splits[1]! - splits[0]!) * transition : 0
  into.near = near
  into.far = far
  into.fadePlane = fadePlane
  into.fadeLength = far - fadePlane
  into.nearFadeLength = before
  return into
}

/** A cascade's bounding sphere as a record its reader keeps and writes again: its centre's depth along the view axis and its radius,
 *  an instance of its own shape. An object written `{ depth, … }` shares the shape of every object whose first field is `depth` — a
 *  decal scene's holds its depth view there —, its `depth` then held as any value, and each number written into it boxed. */
export class CascadeSphere {
  depth = 0
  radius = 0
}

/** The sphere that bounds the slice of the view's frustum between depths `near` and `far` (`tanX`, `tanY` the tangents of its half fields), as its centre's depth along the view axis
 *  and its radius: the centre that makes the far and near corners equally far, held between the planes; the radius reaches the farthest corner, at least 1. */
export function cascadeSphere(
  near: number,
  far: number,
  tanX: number,
  tanY: number,
  into = new CascadeSphere(),
) {
  sphereRange.near = near
  sphereRange.far = far
  sphereTan.tanX = tanX
  sphereTan.tanY = tanY
  return cascadeSphereIn(sphereRange, sphereTan, into)
}

/** The range and the tangents `cascadeSphere` and `cascadeSphereOf` hand on, written at each call. */
const sphereRange = { near: 0, far: 0 }
const sphereTan = { tanX: 0, tanY: 0 }

/** The view's tangents of its half fields, as a frame hands them: a record, its doubles no arguments. */
export interface ViewTangents {
  readonly tanX: number
  readonly tanY: number
}

/** `cascadeSphere` of the slice `range` of a view of tangents `tan`, read here: handed records, no number, which a call boxes where the
 *  optimiser leaves it in place. */
export function cascadeSphereIn(
  range: { readonly near: number; readonly far: number },
  tan: ViewTangents,
  into = new CascadeSphere(),
) {
  const near = range.near
  const far = range.far
  const tanX = tan.tanX
  const tanY = tan.tanY
  const length = far - near
  const farDiagonal = (tanX * far) ** 2 + (tanY * far) ** 2
  const nearDiagonal = (tanX * near) ** 2 + (tanY * near) ** 2
  const depth = Math.min(
    far,
    Math.max(near, far - ((nearDiagonal - farDiagonal) / (2 * length) + length * 0.5)),
  )
  const reach = Math.max(farDiagonal + (far - depth) ** 2, nearDiagonal + (depth - near) ** 2)
  into.depth = depth
  into.radius = Math.max(Math.sqrt(reach), 1)
  return into
}

/** The bounding sphere of cascade `index` of `sun` seen by `view` (`tanX`, `tanY` the tangents of the view's half fields): its centre's depth along the view axis and its radius,
 *  written into `into`, the cascade's range into `range`. */
export function cascadeSphereOf(
  sun: SunCascadeSettings,
  view: ViewCascadeSettings,
  index: number,
  tanX: number,
  tanY: number,
  into = new CascadeSphere(),
  range = createCascadeRange(),
) {
  sphereTan.tanX = tanX
  sphereTan.tanY = tanY
  return cascadeSphereAt(sun, view, index, sphereTan, into, range)
}

/** `cascadeSphereOf` of a view of tangents `tan`, handed as their record: what a frame asks for each cascade, with nothing boxed. */
export function cascadeSphereAt(
  sun: SunCascadeSettings,
  view: ViewCascadeSettings,
  index: number,
  tan: ViewTangents,
  into = new CascadeSphere(),
  range = createCascadeRange(),
) {
  cascadeRange(sun, view, index, range)
  return cascadeSphereIn(range, tan, into)
}
