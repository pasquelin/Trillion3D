import { wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'

/**
 * A CANOPY LAID AS A SURFACE: how a meadow's blades seen from afar take the light, for the blades a
 * pixel narrows to nothing and for the ground cover that lays the canopy the image no longer draws
 * (`../../modules/terrain/grass/groundCover.ts`). A blade under a pixel wide writes its face's
 * normal mixed toward the ground's by `BLADE_NORMAL_FAR`, its face turned toward the eye (its width
 * turned square to the ray): the faces the eye sees of a far meadow lean toward it, their mean
 * normal `mix(h, N, BLADE_NORMAL_FAR)`, `h` the way to the eye along the ground (`canopyToward`).
 * Lit so, the canopy is dark against a low sun (the faces seen are the ones it does not reach,
 * the light coming through them as the blades' `transmission`), bright with the sun behind the
 * eye (the faces seen face it), as the blades drawn are: a ground lit as a level sheet instead
 * mirrors a sun 10.9° high ahead at four times the blades' light, more for a darker green, and
 * takes half of it from behind (`bladeOcclusion.test.ts`).
 *
 * A surface whose graph outputs the canopy model (`CANOPY_SHADING_MODEL`) is lit so: its normal
 * leans toward the eye by the canopy's share of the pixel (`canopyNormal`) and it lets the light
 * through as a thin sheet does, the blades' colour times their `transmission` and that share,
 * stopping the light behind it by their `opacity` — its `subsurfaceColor` output read as
 * `(share, transmission, opacity)`. The resolve writes it as a blade's pixel is written: a
 * physical surface, its thin transmission in its target (`SUBSURFACE_FLAG`), no other lighting.
 */

/** How much of the ground's normal a blade's takes once it is under a pixel wide: the far blades'
 *  mixed normal, and a canopy's laid as a surface (`canopyNormal`). */
export const BLADE_NORMAL_FAR = 0.8
/** The shading model the ground cover's graph outputs where it lays a canopy: none of the graph's
 *  own (`GRAPH_SHADING_MODELS`, 0 to 11) nor the toon's (12), carried in no surface flag. */
export const CANOPY_SHADING_MODEL = 13
/** The least length of the view along the ground a canopy's faces turn toward: past it, looking
 *  straight down, they turn toward none. */
const TOWARD_LEAST = 1e-6

type Vec3 = [number, number, number]

/** The way to the eye along a ground of normal `N`, `V` toward the eye (unit): unit, or zero where
 *  the eye looks straight down it. TypeScript twin: `canopyToward`. */
export const canopyTowardWgsl = wgslFn(
  'canopyToward',
  [],
  `fn canopyToward(N:vec3f,V:vec3f)->vec3f{
 let h=V-N*dot(N,V);
 let l=length(h);
 return select(vec3f(0.0),h/l,l>${TOWARD_LEAST});
}`,
)

/** The normal of a ground of normal `N` (unit) a canopy covers by `share`, `V` toward the eye
 *  (unit): its own leaned toward the canopy's, `mix(h, N, BLADE_NORMAL_FAR)` (`canopyToward`), by
 *  that share; unit. TypeScript twin: `canopyNormal`. */
export const canopyNormalWgsl = wgslFn(
  'canopyNormal',
  [canopyTowardWgsl],
  `fn canopyNormal(N:vec3f,V:vec3f,share:f32)->vec3f{
 let c=normalize(mix(canopyToward(N,V),N,${BLADE_NORMAL_FAR}));
 return normalize(mix(N,c,share));
}`,
)

const dot3 = (a: readonly number[], b: readonly number[]) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
const unit = (v: readonly number[]): Vec3 => {
  const l = length3(v[0]!, v[1]!, v[2]!)
  return [v[0]! / l, v[1]! / l, v[2]! / l]
}

/** `canopyToward`'s twin. */
export function canopyToward(n: readonly number[], v: readonly number[]): Vec3 {
  const d = dot3(n, v)
  const h = [0, 1, 2].map((k) => v[k]! - n[k]! * d)
  const l = length3(h[0]!, h[1]!, h[2]!)
  return l > TOWARD_LEAST ? [h[0]! / l, h[1]! / l, h[2]! / l] : [0, 0, 0]
}

/** `canopyNormal`'s twin. */
export function canopyNormal(n: readonly number[], v: readonly number[], share: number): Vec3 {
  const h = canopyToward(n, v)
  const c = unit(h.map((x, k) => x + (n[k]! - x) * BLADE_NORMAL_FAR))
  return unit(n.map((x, k) => x + (c[k]! - x) * share))
}
