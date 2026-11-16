import type { Blending } from '../../../../sdk-core/src/world/constants/index.ts'

/** What `transparentShadow` reads of a surface (a record without `transparent` or `transmission`
 *  is read as not blended, transmitting nothing). */
export type ShadowAsker = {
  readonly transparent?: boolean
  readonly transparentShadow?: boolean
  readonly blending?: Blending
  readonly transmission?: number
  readonly water?: boolean
  readonly sky?: boolean
  readonly family?: string
  readonly roughness?: number
  readonly roughnessMap?: unknown
}

/** Water, a sky and a shadow catcher cast nothing, whatever else they say. */
const castsNothing = (s: ShadowAsker | undefined) =>
  s?.water === true || s?.sky === true || s?.family === 'shadow'

/** @internal The roughness from which a transmissive surface scatters the light it lets through (`castsFrosted`): its lobe
 *  (alpha = roughness², 0.09) spreads the sun's beam over tens of its disks, so what reaches the ground behind is
 *  the surface's glow, not the beam. Clear glass is smoother. */
export const FROSTED_ROUGHNESS = 0.3

/** Whether a blended surface casts into the shadow maps as an opaque one does: a transmissive surface whose
 *  roughness scatters the beam (a frosted globe, `FROSTED_ROUGHNESS`); a smooth one (a window) lets the sun through,
 *  as glass does, and so does one whose map holds its roughness, its factor saying nothing of it (1 by default in a glTF window). Water, a sky and a shadow catcher cast nothing. Decided once at open on a page
 *  (`PageRec.frosted`), as its blending is: a roughness or transmission written later in the session
 *  keeps the casting it opened with. */
export const castsFrosted = (s: ShadowAsker | undefined) =>
  (s?.transmission ?? 0) > 0 &&
  (s?.roughness ?? 0) >= FROSTED_ROUGHNESS &&
  !s?.roughnessMap &&
  !castsNothing(s)

/** Whether a blended surface is drawn into the imprints as an opaque one is: one that transmits. The distance fields hold it (the compiler
 *  leaves out the triangles of a surface blended by its alpha alone, `distance_field/scene.rs`), so a ray stops on it, and an imprint without it
 *  shows what lies behind it, at another depth: a glass tower's curtain wall read as its dark core. Water, a sky and a shadow catcher
 *  draw nothing there. Decided once at open on a page (`PageRec.carded`), as its blending is. */
export const showsInImprints = (s: ShadowAsker | undefined) =>
  (s?.transmission ?? 0) > 0 && !s?.transparent && !castsNothing(s)

/** Whether the imprints draw page record `rec`: an opaque one, and a blended one whose surface shows there (`PageRec.carded`). */
export const drawsIntoImprints = (rec: {
  readonly transparent?: boolean
  readonly carded?: boolean
}) => !rec.transparent || rec.carded === true

/** Whether page record `rec` casts into the shadow maps: an opaque one, and a frosted blended one
 *  (`PageRec.frosted`); every other blended one casts nothing into them (`CLUSTER_MAPLESS`). */
export const castsIntoMaps = (rec: {
  readonly transparent?: boolean
  readonly frosted?: boolean
}) => !rec.transparent || rec.frosted === true

/** Whether a blended surface asks its shadow: `transparentShadow` on a normal-blended surface that
 *  does not transmit. Water, a sky and a shadow catcher cast nothing. A surface that wears a graph
 *  or a displacement casts as the blended pass draws it, its opacity its graph's. Its
 *  shadow is a translucent object shadow (`../../modules/shadows/perObject/objectShadowFeed.ts`),
 *  under any shadow maps: its opacity filtered into the light's mask, as dark as the surface is
 *  opaque, the same at every image; the surface itself casts nothing into the maps. */
export const asksTransparentShadow = (s: ShadowAsker | undefined) =>
  s?.transparentShadow === true &&
  s.transparent === true &&
  (s.blending ?? 'normal') === 'normal' &&
  !((s.transmission ?? 0) > 0) &&
  !castsNothing(s)
