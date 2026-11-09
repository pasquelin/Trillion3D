import type { Material } from './material.ts'
import type { Blending } from '../constants/index.ts'

/** The kind name of a material of the decal domain (`material.deferredDecal`). */
export const DECAL_MATERIAL_KIND = 'deferredDecal'

/**
 * THE DECAL DOMAIN (Unreal's `MD_DeferredDecal`): a material made as `material.deferredDecal` is
 * worn by a mesh that draws no surface of its own. The box of its geometry, placed by its pose,
 * is projected along its own `-z` onto the opaque surfaces it holds: at each of their pixels inside
 * the box, its outputs are laid over the surface's own before the lighting reads them — the base
 * colour, the metalness, the roughness and the normal (in the box's axes: `x` right, `y` up, `z`
 * out of the surface) —, its emission added to the lit image, each by its `opacity`. Its texture
 * coordinates are the pixel's place across the box, `(0, 0)` at its corner `(-x, -y)` and `(1, 1)`
 * at `(+x, +y)`, as a plane facing `+z` lies its texture (`geometry.plane`).
 *
 * A decal reads no vertex, so its graph has no vertex normal, pixel normal or vertex colour, and
 * its specular and occlusion are no outputs: the surfaces' targets hold neither as a value.
 */

/** The ways a decal lays its outputs over a surface, by the material's `blending`: `'normal'`
 *  mixes each output with the surface's by its opacity (Unreal's `BLEND_Translucent`);
 *  `'alphaComposite'` adds outputs already multiplied by their opacity to the surface's times one
 *  minus it (`BLEND_AlphaComposite`), and never writes a normal. Any other blending is drawn as
 *  `'normal'`. */
export const DECAL_BLENDS = ['normal', 'alphaComposite'] as const satisfies readonly Blending[]
/** A way a decal lays its outputs over a surface. */
export type DecalBlend = (typeof DECAL_BLENDS)[number]

/** Whether `material` is of the decal domain. */
export const isDecalMaterial = (material: Material) => material.kind === DECAL_MATERIAL_KIND

/** How `material`, a decal, lays its outputs over a surface (`DECAL_BLENDS`). */
export const decalBlendOf = (material: Pick<Material, 'blending'>): DecalBlend =>
  material.blending === 'alphaComposite' ? 'alphaComposite' : 'normal'
