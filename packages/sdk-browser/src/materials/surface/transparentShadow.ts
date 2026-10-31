import type { Blending } from '../../../../sdk-core/src/world/constants/index.ts'

/** What `transparentShadow` reads of a surface (a record without `transparent`, `opacity` or
 *  `transmission` is read as not blended, opaque, transmitting nothing). */
type ShadowAsker = {
  readonly transparent?: boolean
  readonly opacity?: number
  readonly transparentShadow?: boolean
  readonly blending?: Blending
  readonly transmission?: number
  readonly water?: boolean
  readonly sky?: boolean
  readonly family?: string
  readonly graph?: object
  readonly displacement?: object
}

/** Whether a blended surface casts by stochastic opacity: `transparentShadow` on a normal-blended
 *  surface that does not transmit. Water, a sky and a shadow catcher cast nothing, a surface that
 *  wears a graph keeps what its graph says, its record holding no opacity, and a displaced one, the
 *  tessellation's dicing knowing no pixel, stays out. The caster is a
 *  cutout kept where its alpha is above a noise of the map's pixel, which the soft shadow's rays,
 *  the denoise and the temporal pass average into a shadow as dark as the surface is opaque: at
 *  opacity 0 nothing is kept. */
export const asksTransparentShadow = (s: ShadowAsker | undefined) =>
  s?.transparentShadow === true &&
  s.transparent === true &&
  (s.blending ?? 'normal') === 'normal' &&
  !((s.transmission ?? 0) > 0) &&
  s.water !== true &&
  s.sky !== true &&
  s.family !== 'shadow' &&
  !s.graph &&
  !s.displacement

/** Whether a page's record is one the shadow casters read: an opaque one, or a blended one that
 *  asks. */
export const castsFromRecord = (rec: { transparent?: boolean; material?: ShadowAsker }) =>
  !rec.transparent || asksTransparentShadow(rec.material)

/** The opacity a surface's shadow reads, 0 for one that does not ask: a change of it draws the
 *  shadow pages over the surface again. */
export const shadowOpacityOf = (s: ShadowAsker) => (asksTransparentShadow(s) ? (s.opacity ?? 1) : 0)
