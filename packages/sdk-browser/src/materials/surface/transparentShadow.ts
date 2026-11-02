import type { Blending } from '../../../../sdk-core/src/world/constants/index.ts'

/** What `transparentShadow` reads of a surface (a record without `transparent` or `transmission`
 *  is read as not blended, transmitting nothing). */
type ShadowAsker = {
  readonly transparent?: boolean
  readonly transparentShadow?: boolean
  readonly blending?: Blending
  readonly transmission?: number
  readonly water?: boolean
  readonly sky?: boolean
  readonly family?: string
}

/** Whether a blended surface asks its shadow: `transparentShadow` on a normal-blended surface that
 *  does not transmit. Water, a sky and a shadow catcher cast nothing. A surface that wears a graph
 *  or a displacement casts as the blended pass draws it, its opacity its graph's. Its
 *  shadow is a translucent object shadow (`../../lighting/shadows/perObject/objectShadowFeed.ts`),
 *  under any shadow maps: its opacity filtered into the light's mask, as dark as the surface is
 *  opaque, the same at every image; the surface itself casts nothing into the maps. */
export const asksTransparentShadow = (s: ShadowAsker | undefined) =>
  s?.transparentShadow === true &&
  s.transparent === true &&
  (s.blending ?? 'normal') === 'normal' &&
  !((s.transmission ?? 0) > 0) &&
  s.water !== true &&
  s.sky !== true &&
  s.family !== 'shadow'
