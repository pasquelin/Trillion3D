import { linearPartDeterminantOf } from './matrix4.ts'
/**
 * THE ENGINE "SINGULAR MATRIX" RULE, written once, for the CPU AND for the GPU.
 *
 * THE FACT. A transform is singular when it collapses space: its determinant vanishes.
 * Testing it on the RAW determinant says nothing, because a determinant carries scale cubed.
 * A uniform-scale rotation `s` has determinant ±s³: at `s = 1e-7`, perfectly regular,
 * the raw determinant is 1e-21 and falls under any absolute threshold; at `s = 1e7`, equally
 * regular, it is 1e21. An absolute threshold therefore judges scale, never degeneracy.
 *
 * THE RULE, in one sentence. The linear part is divided by the sum of the absolute values of its
 * nine terms — its scale — BEFORE the determinant; it is singular when this normalised
 * determinant does not exceed `DIVISOR_FLOOR`. A zero, infinite or NaN scale is singular:
 * the division then yields nothing.
 *
 * WHERE IT APPLIES. `normalMatrix3` (`matrix3.ts`) on the CPU, `invTranspose3Prep`
 * on the GPU, which names the threshold's WGSL declaration (`../wgsl/constants.ts`) instead of
 * rewriting the number. Both decide the same thing, each in its
 * precision: the CPU in double, the GPU in single. What a singular matrix BECOMES — the
 * flattened-normal convention — is written once, in `../wgsl/inverseTranspose.ts`.
 *
 * WHAT IT DOES NOT COVER. `invertMatrix4` (`matrix4Inverse.ts`) is the full 4×4 inverse, held
 * to the textbook bits, `det === 0` threshold included; it transports no
 * normal, and its contract is that exact threshold, not this rule.
 */

/**
 * The threshold, on the NORMALISED determinant. Under 1e-12, the cube of a scale becomes denormal in
 * single precision: only normalisation crosses that floor, so this threshold judges
 * nothing but the shape of the matrix, never its size.
 */
export const DIVISOR_FLOOR = 1e-20 // also every shader divisor's floor (`../wgsl/constants.ts`)

/**
 * The SCALE of a linear part: the sum of the absolute values of the nine terms of the 3×3 block of a
 * column-major 4×4. This is the normalisation divisor, and the same sum the conformance
 * test reads: one sum, one term order.
 */
export function linearPartScale(m: ArrayLike<number>) {
  return (
    Math.abs(m[0]) +
    Math.abs(m[1]) +
    Math.abs(m[2]) +
    Math.abs(m[4]) +
    Math.abs(m[5]) +
    Math.abs(m[6]) +
    Math.abs(m[8]) +
    Math.abs(m[9]) +
    Math.abs(m[10])
  )
}

/** The squared Frobenius distance of the linear part of the column-major 4×4 at `m[at]` to the
 *  identity: column by column, the squares of its three terms less the identity's, the column's
 *  three summed left to right and then added to the total. */
export function linearPartIdentityDistanceSq(m: ArrayLike<number>, at = 0) {
  // The loop unrolled. The total starts at the first column's sum, not at `0 +` it: a sum of
  // squares is never −0, so the bits are the same. An off-diagonal term less the identity's zero
  // is the term itself (`y − 0 = y`, −0 included), so it is squared as read.
  const x0 = m[at],
    y0 = m[at + 1],
    z0 = m[at + 2]
  const x1 = m[at + 4],
    y1 = m[at + 5],
    z1 = m[at + 6]
  const x2 = m[at + 8],
    y2 = m[at + 9],
    z2 = m[at + 10]
  return (
    (x0 - 1) ** 2 +
    y0 ** 2 +
    z0 ** 2 +
    (x1 ** 2 + (y1 - 1) ** 2 + z1 ** 2) +
    (x2 ** 2 + y2 ** 2 + (z2 - 1) ** 2)
  )
}

/**
 * Determinant of the NORMALISED linear part, in the WGSL kernel order: the three columns
 * divided by the scale, then `a · (b × c)`. Columns are divided BEFORE the product, never the
 * raw determinant divided by the cube of the scale: `t³` overflows beyond 1e103 and vanishes under
 * 1e-103, which is exactly where this rule is meant to decide. A zero, infinite
 * or NaN scale yields `NaN`, which no `> threshold` comparison accepts.
 */
export function normalizedLinearDeterminant(m: ArrayLike<number>) {
  const t = linearPartScale(m)
  // `0 / 0`, not the global `NaN`: read from the global, the result is boxed on every call.
  if (!(t > 0) || !Number.isFinite(t)) return 0 / 0
  // The three columns divided first, then `linearPartDeterminantOf`: its first-column expansion is
  // the triple product `a · (b × c)` term for term, the same bits.
  return linearPartDeterminantOf(
    m[0] / t,
    m[1] / t,
    m[2] / t,
    m[4] / t,
    m[5] / t,
    m[6] / t,
    m[8] / t,
    m[9] / t,
    m[10] / t,
  )
}

/**
 * THE DECISION, in the very form of the WGSL kernel (`invTranspose3Prep`): the factor that multiplies
 * the adjugate of the linear part.
 *
 *  — `1 / determinant`, the matrix is REGULAR: the inverse-transpose, at the textbook bits.
 *    The passed determinant is the RAW determinant the caller already has; only the decision reads the
 *    normalised determinant, so a regular matrix yields exactly what it used to.
 *  — `1`, the matrix is SINGULAR: the adjugate as-is, with no factor — it would be ±∞. This is
 *    the cross product of the transformed edges, up to a positive factor the consumer
 *    erases by normalising. An EXACTLY ZERO raw determinant lands here too, even when the shape
 *    is regular: the sum of its six products can cancel by compensation where the normalised
 *    version does not, and a zero divisor yields nothing usable. This is the case
 *    the engine already treated this way, adjugate aside, and it remains treated this way — the GPU,
 *    which divides by the NORMALISED determinant, does not have this case and then yields the
 *    inverse-transpose.
 *  — `null`, the scale is neither finite nor strictly positive: the adjugate itself is no longer
 *    worth anything and must be REPLACED by zero, like the kernel's `select(z, cross(…), finite)`.
 *    A NaN term is not fixed by multiplying it by zero, hence `null` rather than a zero factor.
 *
 * The published form; the engine's own reads `adjugateFactorOrNaN`, the same decision.
 */
export function adjugateFactor(m: ArrayLike<number>, determinant: number) {
  const factor = adjugateFactorOrNaN(m, determinant)
  return Number.isNaN(factor) ? null : factor
}

/** `adjugateFactor` with `NaN` where it gives `null`: a number every time, as `normalMatrix3`
 *  reads it at every image — a `number | null` result is boxed on every call. */
export function adjugateFactorOrNaN(m: ArrayLike<number>, determinant: number) {
  const normalized = normalizedLinearDeterminant(m)
  if (Number.isNaN(normalized)) return normalized
  if (determinant === 0 || !(Math.abs(normalized) > DIVISOR_FLOOR)) return 1
  return 1 / determinant
}
