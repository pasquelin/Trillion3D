import type { Written } from '../../../../frame/frameRecord.ts'
import {
  CascadeSphere,
  cascadeCount,
  cascadeRange,
  cascadesDistance,
  cascadeSphereIn,
  createCascadeRange,
  type SunCascadeSettings,
  type ViewCascadeSettings,
} from '../../../../lighting/shadows/classic/cascadeSplits.ts'

/**
 * THE DISTANCE-FIELD CASCADE OF A SUN WITH CLASSIC SHADOW MAPS: the one cascade after the shadow-mapped ones, from where the last of them ends (the view's near plane when the
 * sun has none) to the sun's distance-field distance, traced by rays through the meshes' distance fields. It is the last cascade, so its range does not grow: it fades to nothing
 * over the share of its length the other cascades fade over, the view's transition scale in it, times `farTransitionScale` (0 to 1), by moving its fade plane in; it fades
 * in from the last shadow-mapped cascade over that cascade's fade length. All lengths are centimetres, the unit of the shadow settings.
 */
export interface FieldCascade {
  /** Where the cascade's slice of the view's depth begins and ends. */
  readonly near: number
  readonly far: number
  /** The depth where its weight begins to fall to nothing, and the length of that fall. */
  readonly fadePlane: number
  readonly fadeLength: number
  /** The length, before `near`, over which its weight rises from nothing (the last shadow-mapped cascade's fade; 0 when there is none). */
  readonly nearFadeLength: number
  /** The sphere that holds the slice: its centre's depth along the view axis and its radius. */
  readonly centre: number
  readonly radius: number
}

/** What decides whether a sun has the cascade: the view's switches and the sun's own. */
export interface FieldCascadeInput {
  readonly sun: SunCascadeSettings
  readonly view: ViewCascadeSettings
  /** The sun's distance-field distance, scaled by the view's (`distanceFieldDistanceScale`), centimetres; 0 where the sun has none (`fieldShadowCascade` off). */
  readonly reach: number
  readonly farTransitionScale: number
  /** The half fields' tangents of the view. */
  readonly tan: readonly [number, number]
}

/** A cascade to write a sun's into (`fieldCascade`). */
export const createFieldCascade = (): Written<FieldCascade> => ({
  near: 0,
  far: 0,
  fadePlane: 0,
  fadeLength: 0,
  nearFadeLength: 0,
  centre: 0,
  radius: 0,
})

/** The last shadow-mapped cascade's range, the slice's range, the view's tangents and the slice's sphere, worked in place. */
const last = createCascadeRange()
const slice = { near: 0, far: 0 }
const sliceTan = { tanX: 0, tanY: 0 }
const sphere = new CascadeSphere()

/** The cascade of the sun, written into `into`, or none where its reach does not pass the end of the shadow-mapped cascades (or there are none and the reach is 0). */
export function fieldCascade(
  { sun, view, reach, farTransitionScale, tan }: FieldCascadeInput,
  into: Written<FieldCascade> = createFieldCascade(),
): FieldCascade | undefined {
  const count = cascadeCount(sun, view)
  // The cascades' distance where there are cascades (they are, so the view allows some), else the view's near plane; the clamps
  // worked here: a number handed back from a call the optimiser leaves in place is boxed.
  const near = count > 0 ? cascadesDistance(sun, view) : view.near
  if (!(count > 0 ? reach > near : reach > 0)) return undefined
  // eslint-disable-next-line no-restricted-syntax -- `clamp` called here boxes its number (`fieldShadowAlloc.test.ts`)
  const transition = sun.transitionFraction * Math.min(2, Math.max(0, view.transitionScale))
  // eslint-disable-next-line no-restricted-syntax -- `clamp` called here boxes its number (`fieldShadowAlloc.test.ts`)
  const fadeLength = (reach - near) * transition * Math.min(1, Math.max(0, farTransitionScale))
  let nearFadeLength = 0
  if (count > 0) {
    cascadeRange(sun, view, count - 1, last)
    nearFadeLength = (last.far - last.near) * transition
  }
  slice.near = near
  slice.far = reach
  sliceTan.tanX = tan[0]
  sliceTan.tanY = tan[1]
  cascadeSphereIn(slice, sliceTan, sphere)
  into.near = near
  into.far = reach
  into.fadePlane = reach - fadeLength
  into.fadeLength = fadeLength
  into.nearFadeLength = nearFadeLength
  into.centre = sphere.depth
  into.radius = sphere.radius
  return into
}
