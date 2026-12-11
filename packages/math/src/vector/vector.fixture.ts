// Dot products the tests and their CPU twins build expectations with, beside the kernel's own
// (`dotVector3`, `dotScalar3` in `vector.ts`): each its terms in a fixed order, hence the same bits
// at every caller.

/** `a · b` over every component of `a`, summed from zero in index order: a reduction's start and
 *  order (a lone `-0` term sums to `+0`). */
export function dotN(a: ArrayLike<number>, b: ArrayLike<number>) {
  let sum = 0
  for (let k = 0; k < a.length; k++) sum += a[k] * b[k]
  return sum
}

/** `a · b` on two components: `a[0]·b[0] + a[1]·b[1]`. */
export const dotVector2 = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1]
