// Tuple arithmetic and dot products the tests and the GPU proofs build their expectations with
// (`vectorTuple.ts`, and `vector.ts`'s `dotVector3`/`dotScalar3`, hold the engine's own): each sums
// its terms in a fixed order, hence the same bits at every caller.
import { addVector3, dotVector3 } from './vector.ts'
import type { Vec3 } from './vectorTuple.ts'

/** A sum in a fresh tuple. */
export const add = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 =>
  addVector3<Vec3>([0, 0, 0], a, b)
/** `a` times `s` in a fresh tuple. */
export const scale = (a: ArrayLike<number>, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
/** The direction `d` reflected about the unit normal `n`, `d − 2(d·n)n` (WGSL’s `reflect`), in a
 *  fresh tuple. */
export const reflect = (d: ArrayLike<number>, n: ArrayLike<number>): Vec3 => {
  const k = 2 * dotVector3(d, n)
  return [d[0] - k * n[0], d[1] - k * n[1], d[2] - k * n[2]]
}

/** `a · b` over every component of `a`, summed from zero in index order: a reduction's start and
 *  order (a lone `-0` term sums to `+0`). */
export function dotN(a: ArrayLike<number>, b: ArrayLike<number>) {
  let sum = 0
  for (let k = 0; k < a.length; k++) sum += a[k] * b[k]
  return sum
}

/** `a · b` on two components: `a[0]·b[0] + a[1]·b[1]`. */
export const dotVector2 = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1]
