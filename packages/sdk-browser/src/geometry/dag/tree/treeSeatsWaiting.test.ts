// The seats of rows that wait, are taken over, parked or grown: the cases where a group is not simply the cell's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementField } from '../placement/placementTree.fixture.ts'
import { packDagSelection } from '../pack/pack.ts'
import { dagRootCounts } from '../pack/packCapacity.ts'
import { appendDagRoots } from '../pack/packAppend.ts'
import { createPlacementRows } from '../../../placement/rows/rows.ts'
import { setRowCell } from '../../partition/rowCells.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { TREE_SPAN } from '../placement/placementTree.ts'
import type { DagRoot } from '../types.ts'
import { createTreeSeats } from './treeSeats.ts'
import {
  groupsOf,
  keyOf,
  leave,
  mixed,
  outOf,
  permutation,
  place,
  streamed,
} from './treeSeats.fixture.ts'

test('a parked copy of a model’s one cell is never traded: drawn again with no key, it would stay in the group it was sent to', () => {
  const s = streamed()
  const zero = place(s, 0, 40).taken,
    one = place(s, 1, 40).taken
  // The first parked row of cell 1's group becomes a copy's, parked: it keeps its cell (`cellCopies.ts`).
  const g1 = Math.floor(s.tree.slot[one[0]] / TREE_SPAN)
  let copy = -1
  for (let k = g1 * TREE_SPAN; copy < 0; k++)
    if (s.packed.rootNodes[s.tree.order[k]] === NO_INDEX) copy = s.tree.order[k]
  s.free.splice(s.free.indexOf(copy), 1)
  setRowCell(s.rows, copy, { cell: -1, node: 0, instance: 0, hlod: -1, proxy: false })
  s.seats.follow(copy, outOf().out)
  // Cell 0's first row handed to cell 1 trades into cell 1's group, then cell 1 leaves.
  setRowCell(s.rows, zero[0], { cell: 1, node: 40, instance: 0, hlod: 1, proxy: false })
  s.seats.follow(zero[0], outOf().out)
  leave(s, [...one, zero[0]])
  // The copy drawn again: it stands where it was, not among cell 0's rows.
  s.packed.rootNodes[copy] = s.packed.rootBases[copy]
  s.seats.follow(copy, outOf().out)
  assert.equal(Math.floor(s.tree.slot[copy] / TREE_SPAN), g1, 'the copy kept its group')
  assert.equal(mixed(s), 0)
  permutation(s)
})

test('a row taken back in the same fit and not weighed yet is never traded as a parked one', () => {
  const s = streamed()
  // Group 0 holds spare rows alone: its last and first rows, and the first of group 1, taken back by cell 0.
  const [last, first, other] = [TREE_SPAN - 1, 0, TREE_SPAN].map((k) => s.tree.order[k])
  for (const w of [last, first, other]) {
    s.free.splice(s.free.indexOf(w), 1)
    setRowCell(s.rows, w, { cell: 0, node: w, instance: 0, hlod: 0, proxy: false })
    s.packed.rootNodes[w] = s.packed.rootBases[w]
  }
  const before = s.seats.seating,
    slot = s.tree.slot[first]
  // The last claims group 0 where it stands; the other trades in before the first is weighed.
  for (const w of [last, other, first]) s.seats.follow(w, outOf().out)
  assert.equal(s.tree.slot[first], slot, 'the row already in its cell’s group keeps its slot')
  assert.equal(s.seats.seating, before + 1, 'one trade: the row of another group')
  assert.equal(mixed(s), 0)
  permutation(s)
})

test('no group free: a row waits where it stands, the one case a group mixes cells, until a cell leaves', () => {
  // 1500 rows: 23 whole groups of spare rows, and 28 more beside the model's placements.
  const s = streamed()
  // The model's placements drawn: the group beside them is no cell's.
  for (let w = 1500; w < 1600; w++) s.packed.rootNodes[w] = s.packed.rootBases[w]
  const first = place(s, 0, 64).taken
  for (let cell = 1; cell < 23; cell++) place(s, cell, 64)
  const { slots } = place(s, 23, 20)
  assert.deepEqual(slots, [], 'nothing to trade with')
  assert.equal(mixed(s), 1, 'cell 23 among the model’s placements, and no other group')
  permutation(s)
  // Cell 0 leaves: its group is free again, whole, and the rows waiting take it.
  leave(s, first)
  const { slots: retried, out } = outOf()
  s.seats.retry(out)
  assert.ok(retried.length > 0)
  assert.equal(mixed(s), 0)
  assert.equal(groupsOf(s, keyOf(23)), 1)
  permutation(s)
})

test('a growth’s members are weighed together before any is seated: the last group of its cell, shared with a model’s placements, is not the cell’s', () => {
  // 1500 parked rows and 100 placements of a loaded model, packed with room; then grown by 70 rows
  // cell 0 placed and 30 more of the model's placements, all drawn: the cell's run fills a group
  // and 6 rows beside the model's 30 in the next.
  const field = placementField(42, 6),
    rows = { ...createPlacementRows(1570), cells: [] }
  const roots: DagRoot[] = field.slice(0, 1700).map((root, w) => ({
    ...root,
    parked: w < 1600,
    ...(w < 1500 && { placement: { rows, index: w } }),
    ...(w >= 1600 && w < 1670 && { placement: { rows, index: w - 100 } }),
  }))
  const counts = dagRootCounts(roots)
  const packed = packDagSelection(roots.slice(0, 1600), {
      pages: 2 * counts.pages,
      nodes: 2 * counts.nodes,
      worlds: 2048,
    }),
    tree = packed.placementTree!
  const seats = createTreeSeats(packed, tree)
  for (let index = 1500; index < 1570; index++)
    setRowCell(rows, index, { cell: 0, node: index, instance: 0, hlod: 0, proxy: false })
  assert.ok(appendDagRoots(packed, roots.slice(1600)), 'grown in place')
  // Followed as a fit takes them: increasing.
  const { out } = outOf()
  for (let w = 1600; w < 1700; w++) seats.follow(w, out)
  const s = { roots, rows, packed, tree, seats, free: [] }
  assert.equal(mixed(s), 0, 'no group holds the cell’s rows and the model’s placements')
  assert.equal(groupsOf(s, keyOf(0)), 2)
  permutation(s)
})

test('a row waiting for a group takes the slot a row of its own cell leaves, though no group is free', () => {
  const s = streamed()
  // The model's placements drawn, then 23 cells of a group each: no group is free.
  for (let w = 1500; w < 1600; w++) s.packed.rootNodes[w] = s.packed.rootBases[w]
  const first = place(s, 0, 64).taken
  for (let cell = 1; cell < 23; cell++) place(s, cell, 64)
  // One row more of cell 0, its group full: it waits among the model's placements.
  place(s, 0, 1)
  assert.equal(mixed(s), 1)
  // A row of cell 0 leaves: its group keeps its owner, a slot of it parked.
  leave(s, [first[0]])
  const { slots, out } = outOf()
  s.seats.retry(out)
  assert.ok(slots.length > 0, 'the waiting row traded into the slot left')
  assert.equal(mixed(s), 0)
  assert.equal(groupsOf(s, keyOf(0)), 1)
  permutation(s)
})

test('the build seats each cell placed before it in groups of its own, which the seats hold as they find them', () => {
  const field = placementField(40, 6),
    rows = { ...createPlacementRows(1500), cells: [] }
  const roots: DagRoot[] = field.map((root, w) => ({
    ...root,
    parked: w >= 300,
    ...(w < 1500 && { placement: { rows, index: w } }),
  }))
  // Rows 0..299 placed by ten cells of thirty, strewn: row w in cell w mod 10.
  for (let w = 0; w < 300; w++)
    setRowCell(rows, w, { cell: w % 10, node: w, instance: 0, hlod: 0, proxy: false })
  const packed = packDagSelection(roots),
    tree = packed.placementTree!
  const seats = createTreeSeats(packed, tree)
  assert.deepEqual(seats.unseated(), [], 'every row placed sits in its cell’s group')
  for (let cell = 0; cell < 10; cell++) {
    const slots = Array.from({ length: 300 }, (_, w) => w)
      .filter((w) => w % 10 === cell)
      .map((w) => tree.slot[w])
    assert.equal(new Set(slots.map((k) => Math.floor(k / TREE_SPAN))).size, 1, `cell ${cell}`)
  }
})
