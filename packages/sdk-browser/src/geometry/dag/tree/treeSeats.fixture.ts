// The seats' fixture: a streamed field of parked placement rows, and the moves a session makes on it.
import assert from 'node:assert/strict'
import { placementField } from '../placement/placementTree.fixture.ts'
import { packDagSelection } from '../pack/pack.ts'
import { createPlacementRows } from '../../../placement/rows/rows.ts'
import { setRowCell } from '../../partition/rowCells.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { TREE_SPAN } from '../placement/placementTree.ts'
import { seatKey } from '../placement/placementOrder.ts'
import type { DagRoot } from '../types.ts'
import { createTreeSeats } from './treeSeats.ts'

/** A field of 40² placements, the first `rowsOf` a partition's rows — its cells column made with them —, all parked as a
 *  session sizes them, the last a loaded model's placements, parked; its packing with the tree seated, its seats, and the
 *  rows' free list, last in first out, shuffled as streaming leaves it. */
export function streamed(rowsOf = 1500, seed = 5) {
  const field = placementField(40, 6),
    rows = { ...createPlacementRows(rowsOf), cells: [] }
  const roots: DagRoot[] = field.map((root, w) => ({
    ...root,
    parked: true,
    ...(w < rowsOf && { placement: { rows, index: w } }),
  }))
  const packed = packDagSelection(roots),
    tree = packed.placementTree!
  const free = Array.from({ length: rowsOf }, (_, k) => k),
    next = lcgRandom(seed)
  for (let k = free.length - 1; k > 0; k--) {
    const j = Math.floor(next() * (k + 1))
    ;[free[k], free[j]] = [free[j], free[k]]
  }
  return { roots, rows, packed, tree, seats: createTreeSeats(packed, tree), free }
}

export type Streamed = ReturnType<typeof streamed>

/** Where `follow` writes a trade: the slots it marks, collected. */
export function outOf() {
  const slots: number[] = []
  return {
    slots,
    out: { slots: { mark: (k: number) => void slots.push(k) }, groups: new Set<number>() },
  }
}

/** `count` rows taken from the free list for cell `cell` of instance `instance` — or, of HLOD level `actor`, HLOD cell
 *  `cell`'s actor —: each lies in it, its root taken back, then the seats weigh each. The rows and the slots traded. */
export function place(s: Streamed, cell: number, count: number, instance = 0, actor?: number) {
  const taken = s.free.splice(s.free.length - count, count).reverse()
  const { slots, out } = outOf()
  taken.forEach((w, node) => {
    setRowCell(
      s.rows,
      w,
      actor === undefined
        ? { cell, node, instance, hlod: cell, proxy: false }
        : { cell: -1, node, instance, hlod: cell, proxy: true, actor },
    )
    s.packed.rootNodes[w] = s.packed.rootBases[w]
  })
  for (const w of taken) s.seats.follow(w, out)
  return { taken, slots }
}

/** Rows `taken` parked, in no cell, given back to the free list, and weighed. */
export function leave(s: Streamed, taken: readonly number[]) {
  const { out } = outOf()
  for (const w of taken) {
    setRowCell(s.rows, w, undefined)
    s.packed.rootNodes[w] = NO_INDEX
    s.free.push(w)
  }
  for (const w of taken) s.seats.follow(w, out)
}

/** The keys of the drawn members of each group that holds any. */
export function groupKeys(s: Streamed) {
  const groups: Set<number>[] = []
  for (let g = 0; g * TREE_SPAN < s.tree.count; g++) {
    const keys = new Set<number>()
    for (let k = g * TREE_SPAN; k < Math.min(s.tree.count, (g + 1) * TREE_SPAN); k++) {
      const w = s.tree.order[k]
      if (w !== NO_INDEX && s.packed.rootNodes[w] !== NO_INDEX) keys.add(seatKey(s.roots, w)!)
    }
    if (keys.size) groups.push(keys)
  }
  return groups
}

/** The groups whose drawn members lie under more than one key. */
export const mixed = (s: Streamed) => groupKeys(s).filter((keys) => keys.size > 1).length

/** The groups that hold a drawn row of key `key`. */
export const groupsOf = (s: Streamed, key: number) =>
  groupKeys(s).filter((keys) => keys.has(key)).length

/** The order and the slots stay one permutation. */
export function permutation(s: Streamed) {
  for (let k = 0; k < s.tree.count; k++) assert.equal(s.tree.slot[s.tree.order[k]], k, `slot ${k}`)
}

/** The key of cell `cell` of instance `instance`; of HLOD cell `cell`'s actor with `actor` (`seatKey`). */
export const keyOf = (cell: number, instance = 0, actor = false) =>
  instance * 2 ** 32 + 2 * cell + (actor ? 1 : 0)
