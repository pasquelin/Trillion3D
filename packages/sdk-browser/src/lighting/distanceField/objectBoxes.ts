import { BOX_VALUES, boxUnionBox } from '../../../../math/src/geometry/box.ts'

/** THE BOXES OF PLACEMENTS COMPARED, in centimetres, as the tracker decides what a change names. */

export const halfExtent = (box: ArrayLike<number>, k: number) => 0.5 * (box[3 + k] - box[k])

/** How much axis `k` of `both`, the box that holds `a` and `b`, grows a half-extent over the two. */
const growth = (both: Float64Array, a: Float64Array, b: Float64Array, k: number) =>
  halfExtent(both, k) - halfExtent(a, k) - halfExtent(b, k)

/** The box that holds both, into `out`, neither of them, and whether it grows no half-extent by 100
 *  over the two. */
export function holding(out: Float64Array, a: Float64Array, b: Float64Array) {
  for (let k = 0; k < BOX_VALUES; k++) out[k] = a[k]
  boxUnionBox(out, 0, b)
  return growth(out, a, b, 0) < 100 && growth(out, a, b, 1) < 100 && growth(out, a, b, 2) < 100
}
