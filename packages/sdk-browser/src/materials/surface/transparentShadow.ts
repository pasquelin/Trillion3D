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
  readonly roughness?: number
}

/** Water, a sky and a shadow catcher cast nothing, whatever else they say. */
const castsNothing = (s: ShadowAsker | undefined) =>
  s?.water === true || s?.sky === true || s?.family === 'shadow'

/** The roughness from which a transmissive surface scatters the light it lets through (`castsFrosted`): its lobe
 *  (alpha = roughness², 0.09) spreads the sun's beam over tens of its disks, so what reaches the ground behind is
 *  the surface's glow, not the beam. Clear glass is smoother. */
export const FROSTED_ROUGHNESS = 0.3

/** Whether a blended surface casts into the shadow maps as an opaque one does: a transmissive surface whose
 *  roughness scatters the beam (a frosted globe, `FROSTED_ROUGHNESS`); a smooth one (a window) lets the sun through,
 *  as glass does. Water, a sky and a shadow catcher cast nothing. Decided once at open on a page
 *  (`PageRec.frosted`), as its blending is: a roughness or transmission written later in the session
 *  keeps the casting it opened with. */
export const castsFrosted = (s: ShadowAsker | undefined) =>
  (s?.transmission ?? 0) > 0 && (s?.roughness ?? 0) >= FROSTED_ROUGHNESS && !castsNothing(s)

/** Whether page record `rec` casts into the shadow maps: an opaque one, and a frosted blended one
 *  (`PageRec.frosted`); every other blended one casts nothing into them (`CLUSTER_MAPLESS`). */
export const castsIntoMaps = (rec: {
  readonly transparent?: boolean
  readonly frosted?: boolean
}) => !rec.transparent || rec.frosted === true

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
  !castsNothing(s)
