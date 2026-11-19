// The placement tree's groups follow the cells a partition streams in: its rows are seated parked, before any cell places
// them, and the cells take them from free lists in any order; each row taken back joins a group of its cell, so a group's
// box holds one cell, not rows strewn over the whole streamed ring — which a frustum keeps and every ray enters. On a
// generated field, its rows parked as a session opens them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementField } from '../placement/placementTree.fixture.ts'
import { packDagSelection } from '../pack/pack.ts'
import { createPlacementRows } from '../../../placement/rows/rows.ts'
import { placementCell, setRowCell } from '../../partition/rowCells.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { TREE_SPAN } from '../placement/placementTree.ts'
import { cellOf } from '../placement/placementOrder.ts'
import type { DagRoot } from '../types.ts'
import { createTreeRegroup } from './treeRegroup.ts'

/** A field of 40² placements, the first `rowsOf` of them a partition's rows, all parked as a session sizes them, and the
 *  last a loaded model's placements parked; its packing with the tree seated, and its rows. */
function streamed(rowsOf = 1500) {
  const field = placementField(40, 6),
    rows = createPlacementRows(rowsOf)
  const roots: DagRoot[] = field.map((root, w) => ({
    ...root,
    parked: true,
    ...(w < rowsOf && { placement: { rows, index: w } }),
  }))
  // A partition's rows column exists once a cell placed one of them.
  rows.cells = []
  const packed = packDagSelection(roots)
  return { roots, rows, packed, tree: packed.placementTree! }
}

/** The rows a cell takes, from the free list as streaming left it: shuffled. */
function shuffledRows(count: number, seed: number) {
  const list = Array.from({ length: count }, (_, k) => k),
    next = lcgRandom(seed)
  for (let k = list.length - 1; k > 0; k--) {
    const j = Math.floor(next() * (k + 1))
    ;[list[k], list[j]] = [list[j], list[k]]
  }
  return list
}

/** What placement `w` lies in: its cell, or the HLOD cell whose actor it is a row of. */
function liesIn(s: ReturnType<typeof streamed>, w: number) {
  const at = placementCell(s.roots[w].placement)
  return at && at.actor !== undefined ? `actor of ${at.hlod}` : cellOf(s.roots, w)
}

/** The groups whose drawn members lie in more than one cell or HLOD actor, or in one and outside any. */
function mixedGroups(s: ReturnType<typeof streamed>) {
  let mixed = 0
  for (let g = 0; g * TREE_SPAN < s.tree.count; g++) {
    const cells = new Set<number | string | undefined>()
    for (let k = g * TREE_SPAN; k < Math.min(s.tree.count, (g + 1) * TREE_SPAN); k++) {
      const w = s.tree.order[k]
      if (w !== NO_INDEX && s.packed.rootNodes[w] !== NO_INDEX) cells.add(liesIn(s, w))
    }
    if (cells.size > 1) mixed++
  }
  return mixed
}

/** Cell `cell` placed on rows `taken` — or, of HLOD level `actor`, HLOD cell `cell`'s actor —: each row lies in it and its root is taken
 *  back, then `regroup` hears of each. */
function place(
  s: ReturnType<typeof streamed>,
  cell: number,
  taken: readonly number[],
  regroup?: ReturnType<typeof createTreeRegroup>,
  actor?: number,
) {
  const marked: number[] = []
  const out = {
    slots: { marked, mark: (k: number) => void marked.push(k) },
    groups: new Set<number>(),
  }
  regroup?.begin()
  taken.forEach((w, node) => {
    setRowCell(
      s.rows,
      w,
      actor === undefined
        ? { cell, node, instance: 0, hlod: cell, proxy: false }
        : { cell: -1, node, instance: 0, hlod: cell, proxy: true, actor },
    )
    s.packed.rootNodes[w] = s.packed.rootBases[w]
  })
  for (const w of taken) regroup?.regroup(w, out)
  return out
}

/** Twelve cells of 50 rows each, from the shuffled free list. */
const cellsOf = (order: number[]) =>
  Array.from({ length: 12 }, (_, c) => order.slice(c * 50, (c + 1) * 50))

test('rows streamed in without regrouping leave groups over many cells', () => {
  const s = streamed()
  cellsOf(shuffledRows(1500, 5)).forEach((taken, cell) => place(s, cell, taken))
  assert.ok(mixedGroups(s) > 6, `${mixedGroups(s)} groups mix cells`)
})

test('each row a cell placed joins a group of its cell', () => {
  const s = streamed(),
    regroup = createTreeRegroup(s.packed, s.tree)
  cellsOf(shuffledRows(1500, 5)).forEach((taken, cell) => place(s, cell, taken, regroup))
  assert.equal(mixedGroups(s), 0)
  // The order and the slots stay one permutation.
  for (let k = 0; k < s.tree.count; k++) assert.equal(s.tree.slot[s.tree.order[k]], k, `slot ${k}`)
})

test('a trade names both slots and both groups, and a model’s parked placements keep their seats', () => {
  const s = streamed(),
    regroup = createTreeRegroup(s.packed, s.tree)
  const seats = Array.from({ length: 100 }, (_, k) => s.tree.slot[1500 + k])
  let named = 0
  for (const [cell, taken] of cellsOf(shuffledRows(1500, 9)).entries()) {
    const out = place(s, cell, taken, regroup)
    named += out.slots.marked.length
    for (const k of out.slots.marked)
      assert.ok(out.groups.has(Math.floor(k / TREE_SPAN)), `group of slot ${k}`)
  }
  assert.ok(named > 0, 'rows were traded')
  assert.deepEqual(
    Array.from({ length: 100 }, (_, k) => s.tree.slot[1500 + k]),
    seats,
    'a loaded model’s rows are never traded',
  )
})

test('a cell that left gives its groups to the cells that come after it', () => {
  const s = streamed(),
    regroup = createTreeRegroup(s.packed, s.tree)
  const order = shuffledRows(1500, 11),
    cells = cellsOf(order)
  cells.forEach((taken, cell) => place(s, cell, taken, regroup))
  // The first six cells leave: their rows parked, in no cell.
  for (const taken of cells.slice(0, 6))
    for (const w of taken) {
      setRowCell(s.rows, w, undefined)
      s.packed.rootNodes[w] = NO_INDEX
    }
  // Twelve more cells come, on rows the free list hands back last in, first out, and on rows never taken.
  const freed = cells.slice(0, 6).flat().reverse(),
    fresh = order.slice(600, 1200)
  const next = [...freed, ...fresh]
  for (let c = 0; c < 12; c++) place(s, 100 + c, next.slice(c * 50, (c + 1) * 50), regroup)
  assert.equal(mixedGroups(s), 0)
})

test('the rows of an HLOD cell’s actor gather apart, in no cell’s group and in none of another actor’s', () => {
  const s = streamed(),
    regroup = createTreeRegroup(s.packed, s.tree)
  const order = shuffledRows(1500, 13)
  // Six cells come, then the actors of HLOD cells 3 and 4 — the ids of two cells — on rows strewn as the cells’, then six more cells.
  for (let c = 0; c < 6; c++) place(s, c, order.slice(c * 50, c * 50 + 50), regroup)
  place(s, 3, order.slice(300, 340), regroup, 1)
  place(s, 4, order.slice(340, 380), regroup, 2)
  for (let c = 0; c < 6; c++) place(s, 6 + c, order.slice(380 + c * 50, 380 + c * 50 + 50), regroup)
  assert.equal(mixedGroups(s), 0)
  for (let k = 0; k < s.tree.count; k++) assert.equal(s.tree.slot[s.tree.order[k]], k, `slot ${k}`)
})
