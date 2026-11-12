/**
 * THE BLENDED FAMILY OF A COLLECTION'S PRIMITIVES (`collect.ts`): whether a primitive's pages are
 * drawn blended or opaque, as a collection gives them — at the open, or as a source joins the
 * session again in the class a material moved it to (`../../placement/append/classMove.ts`).
 */

/** Whether a primitive's pages are drawn blended at the open — a surface that transmits too: its
 *  pages stream and coarsen as any, the transparent pass composing them
 *  (`../../blend/prepare.ts`). No opaque page stands in for it; past its cell, its HLOD wears
 *  its material flattened opaque, or blended as it is on a merged layer's section
 *  (`../hlod/worldRecords.ts`). A material moved into or out of blended later has its source
 *  collected again, in the family of its new class (`../../placement/append/classMove.ts`). */
export const pagesBlend = (primitive: { pass?: string }, surface: BlendedSurface) =>
  primitive.pass === 'clustered-blend' || surfaceBlends(surface)

type BlendedSurface = { transparent: boolean; transmission: number; water?: boolean }
/** Whether a surface is drawn blended: transparent, transmitting, or single-layer water. */
export const surfaceBlends = (surface: BlendedSurface) =>
  surface.transparent || surface.transmission > 0 || surface.water === true
/** Whether the transparent pass draws pages of `root`: a blended root's every page, or the
 *  blended pages of a root that mixes them with opaque ones (`ClusterRoot.mixed`). */
export const rootBlends = (root: {
  pages: readonly { transparent?: boolean }[]
  mixed?: boolean
}) => !!root.mixed || !!root.pages[0]?.transparent

/** Whether `root` is drawn by the transparent pass alone: blended, mixing no opaque page. */
export const rootBlended = (root: {
  pages: readonly { transparent?: boolean }[]
  mixed?: boolean
}) => !root.mixed && !!root.pages[0]?.transparent
