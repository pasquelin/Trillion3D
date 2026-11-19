import { filedCell, placementCell } from '../../partition/rowCells.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { boxEmpty, boxExpandByPoint } from '../../../../../math/src/geometry/box.ts'
import type { DagRoot } from '../types.ts'

/** THE PLACEMENT TREE'S ORDER (`placementTree.ts`): a partition's cells together, then the Morton
 *  curve of the other placements' translations. */

/** Bits a coordinate takes in a Morton code: three of them hold in a double's integer with the
 *  rank beside them, up to `2 ** (53 - 3 * MORTON_BITS)` placements. */
const MORTON_BITS = 10

/** The cell a partition placed placement `w`'s row in, or none: a row of an HLOD actor lies in no
 *  cell (`RowCell.actor`), nor does a copy of a model's one cell (`../../partition/cellCopies.ts`),
 *  on the curve with the others. */
export type Ordered = Pick<DagRoot, 'world' | 'placement'>
export const cellOf = (roots: readonly Ordered[], w: number) => {
  const placement = roots[w].placement,
    at = filedCell(placementCell(placement))
  return at?.actor === undefined ? at?.cell : undefined
}

/**
 * The tree's order of `members`: a partition's rows by their cell, the cell's together, then every
 * other placement on the Morton curve of its translation over the box that holds them — a cell's
 * rows lie together however its rows were filled, the others side by side as they stand.
 */
export function placementOrder(roots: readonly Ordered[], members: number[]) {
  const rankBits = 53 - 3 * MORTON_BITS
  if (roots.length > 2 ** rankBits) return Uint32Array.from(members)
  const celled: number[] = [],
    free: number[] = []
  for (const w of members) (cellOf(roots, w) === undefined ? free : celled).push(w)
  celled.sort((a, b) => cellOf(roots, a)! - cellOf(roots, b)! || a - b)
  const order = new Uint32Array(members.length)
  order.set(celled)
  order.set(mortonOrder(roots, free, rankBits), celled.length)
  return order
}

/** `members` sorted on the Morton curve of their translations over the box that holds them. */
function mortonOrder(roots: readonly Ordered[], members: number[], rankBits: number) {
  const box = new Float64Array(6)
  boxEmpty(box, 0)
  for (const w of members) {
    const e = roots[w].world.elements
    boxExpandByPoint(box, 0, e[12], e[13], e[14])
  }
  const cells = 2 ** MORTON_BITS - 1,
    keys = new Float64Array(members.length)
  members.forEach((w, k) => {
    let code = 0
    for (let a = 0; a < 3; a++) {
      const span = box[3 + a] - box[a],
        q = span > 0 ? Math.floor(((roots[w].world.elements[12 + a] - box[a]) / span) * cells) : 0
      code += spread(clamp(q || 0, 0, cells)) * 2 ** a
    }
    keys[k] = code * 2 ** rankBits + w
  })
  keys.sort()
  return Array.from(keys, (key) => key % 2 ** rankBits)
}

/** `q`'s bits spread three apart, the first at bit 0: one axis of a Morton code. */
function spread(q: number) {
  let code = 0
  for (let bit = 0; bit < MORTON_BITS; bit++) if (q & (1 << bit)) code += 2 ** (3 * bit)
  return code
}
