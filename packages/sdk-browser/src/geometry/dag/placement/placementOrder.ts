import { filedCell, placementCell } from '../../partition/rowCells.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { boxEmpty, boxExpandByPoint } from '../../../../../math/src/geometry/box.ts'
import type { DagRoot } from '../types.ts'

/** THE PLACEMENT TREE'S ORDER (`placementTree.ts`): a partition's rows by the cell they lie in,
 *  each cell's in groups of their own, then its rows no cell holds, then the Morton curve of the
 *  other placements' translations. */

/** Bits a coordinate takes in a Morton code: three of them hold in a double's integer with the
 *  rank beside them, up to `2 ** (53 - 3 * MORTON_BITS)` placements. */
const MORTON_BITS = 10

/** What the order reads of a placement: its world and its row. */
export type Ordered = Pick<DagRoot, 'world' | 'placement'>

/**
 * The key a partition's row placement `w` gathers by in the tree (`../tree/treeSeats.ts`): the
 * placement of its model whose cell placed it (`RowCell.instance`) with that cell — two placements
 * of one partitioned model number their cells alike —, or for a row of an HLOD cell's instanced
 * actor (`RowCell.actor`) the instance with that HLOD cell, apart from every cell's key. None for a
 * row no cell holds, a copy of a model's one cell (`../../partition/cellCopies.ts`) or any other
 * placement. Exact in a double for cell and HLOD cell numbers below 2³¹ and instances below 2²¹.
 */
export function seatKey(roots: readonly Ordered[], w: number) {
  const at = filedCell(placementCell(roots[w]?.placement))
  if (!at) return undefined
  const instance = (at.instance ?? 0) * 2 ** 32
  return at.actor === undefined ? instance + 2 * at.cell : instance + 2 * at.hlod + 1
}

/** Whether placement `w` is a row of a partition (`PlacementRows.cells`, made with its rows by
 *  `placedMesh`): one a cell, an HLOD actor or a copy may hold, parked while none does. */
export const partitionRow = (roots: readonly Ordered[], w: number) =>
  !!roots[w]?.placement?.rows.cells

/** Whether placement `w` is a partition's row that no cell, actor or copy holds now. */
const spareRow = (roots: readonly Ordered[], w: number) => {
  const placement = roots[w].placement
  return !!placement?.rows.cells && !placement.rows.cells[placement.index]
}

/**
 * The tree's order of `members`, laid from a slot that starts a group of `span`: a partition's rows
 * by their key (`seatKey`), each key's run closed by spare rows — a partition's rows no one holds —
 * up to the end of its last group, so no group holds two keys while spare rows last; then the spare
 * rows left, whole groups a cell can claim (`../tree/treeSeats.ts`); then every other placement on
 * the Morton curve of its translation over the box that holds them, side by side as they stand.
 */
export function placementOrder(roots: readonly Ordered[], members: number[], span: number) {
  const rankBits = 53 - 3 * MORTON_BITS
  if (roots.length > 2 ** rankBits) return Uint32Array.from(members)
  const keyed: number[] = [],
    spare: number[] = [],
    free: number[] = []
  for (const w of members)
    if (seatKey(roots, w) !== undefined) keyed.push(w)
    else (spareRow(roots, w) ? spare : free).push(w)
  const keys = new Map(keyed.map((w) => [w, seatKey(roots, w)!]))
  keyed.sort((a, b) => keys.get(a)! - keys.get(b)! || a - b)
  const order = new Uint32Array(members.length)
  let at = 0,
    s = 0
  keyed.forEach((w, k) => {
    order[at++] = w
    const next = keyed[k + 1]
    if (next !== undefined && keys.get(next) === keys.get(w)) return
    while (at % span && s < spare.length) order[at++] = spare[s++]
  })
  while (s < spare.length) order[at++] = spare[s++]
  order.set(mortonOrder(roots, free, rankBits), at)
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
