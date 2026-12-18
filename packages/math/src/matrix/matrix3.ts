import type { NumberSink } from './matrix4.ts'
import { adjugateFactorOrNaN } from './singular.ts'

/**
 * `out = transpose(inverse(3×3 block of m))`, column-major on nine numbers: the matrix that carries
 * the normals of a surface transformed by `m`, including shear and non-uniform scale.
 * The inverse is built from cofactors divided by the determinant, then transposed by moving
 * entries only, with no floating-point operation.
 *
 * SINGULAR MATRIX: the ADJUGATE, undivided, not a zero matrix. What
 * decides singularity is the engine's single rule (`singular.ts`), the same one the
 * WGSL kernel applies — the determinant of the NORMALISED linear part, never the raw
 * determinant, which only judges scale. A regular matrix returns exactly the previous bits: the
 * factor stays `1 / det`, the RAW determinant, and the rule only chooses the branch.
 * A singular pose does not erase the surface, it flattens it onto a plane: its faces keep an
 * area and a normal there. `cof(M)·(e1 × e2) = (M e1) × (M e2)` — the adjugate applied to a local
 * normal IS the cross product of the transformed edges, sign included — and every consumer
 * then normalises, which erases the missing scale factor. Rank ≤ 1, the primitive is
 * collapsed onto a line or a point: the columns are parallel, the adjugate is zero by
 * itself, and the normal comes out zero with no special case writing it. A zero, infinite
 * or NaN scale is the only case written apart: nine zeros, because a NaN term is not fixed
 * by multiplying it. This is the engine convention, the same as the WGSL kernel,
 * where it is written in full; a zero matrix
 * on every singular input would lose the surface.
 */
export function normalMatrix3<T extends NumberSink>(out: T, m: ArrayLike<number>, outOffset = 0) {
  const n11 = m[0],
    n21 = m[1],
    n31 = m[2]
  const n12 = m[4],
    n22 = m[5],
    n32 = m[6]
  const n13 = m[8],
    n23 = m[9],
    n33 = m[10]
  const t11 = n33 * n22 - n32 * n23,
    t12 = n32 * n13 - n33 * n12,
    t13 = n23 * n12 - n22 * n13
  // The determinant expanded along the first column on the cofactors above: the products of
  // `linearPartDeterminant`, whose middle cofactor is `t12` negated, so its difference is this sum.
  const det = n11 * t11 + n21 * t12 + n31 * t13
  // The factor comes from the engine's single rule: `1 / det` if the matrix is regular — the
  // previous bits —, `1` if it is singular, and nothing at all if its scale is neither finite nor
  // strictly positive. The first three cofactors are already here — the determinant
  // required them — and the other six are those of the multiplication below.
  const detInv = adjugateFactorOrNaN(m, det)
  // Zero, infinite or NaN scale: nine zeros, like the WGSL kernel which then replaces its adjugate.
  // The primitive has neither area nor normal left, and nothing non-finite goes into lighting.
  if (Number.isNaN(detInv)) {
    for (let i = 0; i < 9; i++) out[outOffset + i] = 0
    return out
  }
  out[outOffset] = t11 * detInv
  out[outOffset + 3] = (n31 * n23 - n33 * n21) * detInv
  out[outOffset + 6] = (n32 * n21 - n31 * n22) * detInv
  out[outOffset + 1] = t12 * detInv
  out[outOffset + 4] = (n33 * n11 - n31 * n13) * detInv
  out[outOffset + 7] = (n31 * n12 - n32 * n11) * detInv
  out[outOffset + 2] = t13 * detInv
  out[outOffset + 5] = (n21 * n13 - n23 * n11) * detInv
  out[outOffset + 8] = (n22 * n11 - n21 * n12) * detInv
  return out
}

/** The inverse of a column-major 3×3 matrix: the transpose of its normal matrix. */
export function inverse3(m: readonly number[]) {
  const n = normalMatrix3(new Array<number>(9), [
    m[0],
    m[1],
    m[2],
    0,
    m[3],
    m[4],
    m[5],
    0,
    m[6],
    m[7],
    m[8],
    0,
  ])
  return [n[0], n[3], n[6], n[1], n[4], n[7], n[2], n[5], n[8]]
}

/** `a · b`, column-major 3×3. */
export const multiply3 = (a: readonly number[], b: readonly number[]) => [
  a[0] * b[0] + a[3] * b[1] + a[6] * b[2],
  a[1] * b[0] + a[4] * b[1] + a[7] * b[2],
  a[2] * b[0] + a[5] * b[1] + a[8] * b[2],
  a[0] * b[3] + a[3] * b[4] + a[6] * b[5],
  a[1] * b[3] + a[4] * b[4] + a[7] * b[5],
  a[2] * b[3] + a[5] * b[4] + a[8] * b[5],
  a[0] * b[6] + a[3] * b[7] + a[6] * b[8],
  a[1] * b[6] + a[4] * b[7] + a[7] * b[8],
  a[2] * b[6] + a[5] * b[7] + a[8] * b[8],
]

/**
 * A 2D scale, turn and slide composed into a 3 × 3 affine matrix, column-major — entries 0 to 2
 * the first column, 6 and 7 the slide — written into `into`: `translate · scale · rotate(−rotation)`,
 * or, `scaleFirst`, `translate · rotate(−rotation) · scale` (glTF's `KHR_texture_transform`
 * `Translation · Rotation · Scale`), the turn about the origin (a texture's UV transform,
 * `Texture.transform`).
 */
export function composeAffine2(
  into: Float64Array,
  translate: { readonly x: number; readonly y: number },
  scale: { readonly x: number; readonly y: number },
  rotation: number,
  scaleFirst = false,
) {
  const [tx, ty, sx, sy] = [translate.x, translate.y, scale.x, scale.y]
  const [c, s] = [Math.cos(rotation), Math.sin(rotation)]
  into[0] = sx * c
  into[1] = -(scaleFirst ? sx : sy) * s
  into[2] = 0
  into[3] = (scaleFirst ? sy : sx) * s
  into[4] = sy * c
  into[5] = 0
  // The slide as given, a `-0` made `+0`: what the pivot's zero terms summed into it.
  into[6] = tx + 0
  into[7] = ty + 0
  into[8] = 1
  return into
}
