// The surface model a material of each family reads in, and the roughness a Phong exponent reads as,
// apart from the models' shader text (`surfaceModel.ts`): a surface declared (`declareSurface`) and
// a material written as glTF read these alone.
import type { SurfaceFamily } from '../../geometry/pages/surface.ts'
import { SURFACE_MODEL } from './surfaceModelWord.ts'

/** The model a surface of `family` reads in; the physical model otherwise. */
export function familyModel(family: SurfaceFamily): number {
  if (family === 'lambert') return SURFACE_MODEL.diffuse
  if (family === 'normal') return SURFACE_MODEL.normal
  if (family === 'matcap') return SURFACE_MODEL.matcap
  if (family === 'depth') return SURFACE_MODEL.depth
  if (family === 'shadow') return SURFACE_MODEL.shadow
  return SURFACE_MODEL.standard
}

/**
 * The roughness a Blinn–Phong exponent `n` reads as, `(2 / (n + 2))^¼`. The shaders square a
 * roughness into GGX's `α`, and `α² = 2 / (n + 2)` is the exponent the Blinn lobe gives that
 * `α` (`n = 2 / α² − 2`), the match of the two lobes' widths: a highlight 9.6° wide at
 * half its peak for `n = 30`, against 12.3° for the Phong lobe itself, where reading `α` as
 * `2 / (n + 2)` narrowed it to 2.3°.
 */
export const shininessRoughness = (shininess: number) =>
  Math.sqrt(Math.sqrt(2 / (Math.max(0, shininess) + 2)))
