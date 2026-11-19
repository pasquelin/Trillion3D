// The placement tree seats a partition's rows by the cell they lie in: the rows are seated parked, before any cell places
// them, and the cells take them from a last-in-first-out free list; each row a cell places sits in a group its cell holds,
// whatever its place in the numbering, so a group's box holds one cell — not rows strewn over the whole streamed ring,
// which a frustum keeps and every ray enters. On a generated field, its rows parked as a session opens them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementField } from '../placement/placementTree.fixture.ts'
import { packDagSelection } from '../pack/pack.ts'
import { dagRootCounts } from '../pack/packCapacity.ts'
import { appendDagRoots } from '../pack/packAppend.ts'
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
function streamed(rowsOf = 1500, seed = 5) {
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

type Streamed = ReturnType<typeof streamed>

/** Where `follow` writes a trade: the slots it marks, collected. */
function outOf() {
  const slots: number[] = []
  return {
    slots,
    out: { slots: { mark: (k: number) => void slots.push(k) }, groups: new Set<number>() },
  }
}

/** `count` rows taken from the free list for cell `cell` of instance `instance` — or, of HLOD level `actor`, HLOD cell
 *  `cell`'s actor —: each lies in it, its root taken back, then the seats weigh each. The rows and the slots traded. */
function place(s: Streamed, cell: number, count: number, instance = 0, actor?: number) {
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
function leave(s: Streamed, taken: readonly number[]) {
  const { out } = outOf()
  for (const w of taken) {
    setRowCell(s.rows, w, undefined)
    s.packed.rootNodes[w] = NO_INDEX
    s.free.push(w)
  }
  for (const w of taken) s.seats.follow(w, out)
}

/** The keys of the drawn members of each group that holds any. */
function groupKeys(s: Streamed) {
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
const mixed = (s: Streamed) => groupKeys(s).filter((keys) => keys.size > 1).length

/** The groups that hold a drawn row of key `key`. */
const groupsOf = (s: Streamed, key: number) => groupKeys(s).filter((keys) => keys.has(key)).length

/** The order and the slots stay one permutation. */
function permutation(s: Streamed) {
  for (let k = 0; k < s.tree.count; k++) assert.equal(s.tree.slot[s.tree.order[k]], k, `slot ${k}`)
}

/** The key of cell `cell` of instance `instance`; of HLOD cell `cell`'s actor with `actor` (`seatKey`). */
const keyOf = (cell: number, instance = 0, actor = false) =>
  instance * 2 ** 32 + 2 * cell + (actor ? 1 : 0)

test('streamed in without seats, the rows of a cell lie strewn over many groups', () => {
  const s = streamed()
  // The cells placed, their roots taken back, never weighed.
  for (let cell = 0; cell < 12; cell++)
    for (const [node, w] of s.free.splice(s.free.length - 50, 50).entries()) {
      setRowCell(s.rows, w, { cell, node, instance: 0, hlod: cell, proxy: false })
      s.packed.rootNodes[w] = s.packed.rootBases[w]
    }
  assert.ok(mixed(s) > 6, `${mixed(s)} groups mix cells`)
})

test('the rows of one cell fill whole groups, whatever the free list hands it', () => {
  const s = streamed(),
    sizes = [50, 70, 130, 64, 10, 1, 90, 40]
  sizes.forEach((count, cell) => place(s, cell, count))
  assert.equal(mixed(s), 0)
  sizes.forEach((count, cell) =>
    assert.equal(groupsOf(s, keyOf(cell)), Math.ceil(count / TREE_SPAN), `cell ${cell}`),
  )
  permutation(s)
})

test('a cell that leaves frees its groups whole: a long drive holds the groups its cells need, no more', () => {
  const s = streamed(1500, 11),
    next = lcgRandom(7),
    held: { cell: number; taken: number[]; count: number }[] = []
  // Three hundred cells come, six held at a time, the oldest leaving, on rows the free list hands back last in, first out.
  for (let cell = 0; cell < 300; cell++) {
    const count = 1 + Math.floor(next() * 120)
    held.push({ cell, count, taken: place(s, cell, count).taken })
    if (held.length > 6) leave(s, held.shift()!.taken)
  }
  assert.equal(mixed(s), 0)
  const needed = held.reduce((sum, { count }) => sum + Math.ceil(count / TREE_SPAN), 0)
  assert.equal(groupKeys(s).length, needed, 'the groups the cells held hold nothing now')
  for (const { cell, count } of held)
    assert.equal(groupsOf(s, keyOf(cell)), Math.ceil(count / TREE_SPAN), `cell ${cell}`)
  permutation(s)
})

test('two placements of one partitioned model never share a group, their cells numbered alike', () => {
  const s = streamed()
  place(s, 3, 30, 0)
  place(s, 3, 30, 1)
  place(s, 4, 20, 1)
  assert.equal(mixed(s), 0)
  assert.equal(groupsOf(s, keyOf(3, 0)), 1)
  assert.equal(groupsOf(s, keyOf(3, 1)), 1)
  assert.equal(groupKeys(s).length, 3)
})

test('the rows of an HLOD cell’s actor gather apart, in no cell’s group and in none of another actor’s', () => {
  const s = streamed()
  for (let cell = 0; cell < 6; cell++) place(s, cell, 50)
  // The actors of HLOD cells 3 and 4 — the numbers of two cells —, then six more cells.
  place(s, 3, 40, 0, 1)
  place(s, 4, 40, 0, 2)
  for (let cell = 6; cell < 12; cell++) place(s, cell, 50)
  assert.equal(mixed(s), 0)
  assert.equal(groupsOf(s, keyOf(3, 0, true)), 1)
  assert.equal(groupsOf(s, keyOf(3)), 1)
  permutation(s)
})

test('a row weighed again where it sits — a plain move — trades nothing, and a model’s placements keep their seats', () => {
  const s = streamed(),
    seats = Array.from({ length: 100 }, (_, k) => s.tree.slot[1500 + k])
  const placed = Array.from({ length: 10 }, (_, cell) => place(s, cell, 40))
  assert.ok(
    placed.some(({ slots }) => slots.length > 0),
    'rows were traded',
  )
  const { slots, out } = outOf()
  for (const { taken } of placed) for (const w of taken) s.seats.follow(w, out)
  assert.deepEqual(slots, [], 'nothing traded')
  const before = s.seats.seating
  for (const { taken } of placed) for (const w of taken) s.seats.follow(w, outOf().out)
  assert.equal(s.seats.seating, before, 'the seating stands')
  assert.deepEqual(
    Array.from({ length: 100 }, (_, k) => s.tree.slot[1500 + k]),
    seats,
    'a loaded model’s placements are never traded',
  )
})

test('a trade names both its slots and both their groups, and moves the seating', () => {
  const s = streamed(),
    before = s.seats.seating
  const { slots, out } = outOf()
  const taken = s.free.splice(s.free.length - 40, 40)
  taken.forEach((w, node) => {
    setRowCell(s.rows, w, { cell: 0, node, instance: 0, hlod: 0, proxy: false })
    s.packed.rootNodes[w] = s.packed.rootBases[w]
  })
  for (const w of taken) s.seats.follow(w, out)
  assert.ok(slots.length > 0 && slots.length % 2 === 0)
  for (const k of slots) assert.ok(out.groups.has(Math.floor(k / TREE_SPAN)), `group of slot ${k}`)
  assert.equal(s.seats.seating, before + slots.length / 2)
})

test('a row a cell takes over as another cell left it, unparked all along, moves to its new cell’s group', () => {
  const s = streamed()
  const { taken } = place(s, 0, 40)
  place(s, 1, 40)
  // Cell 0's first row handed straight to cell 1: its root never parked.
  setRowCell(s.rows, taken[0], { cell: 1, node: 40, instance: 0, hlod: 1, proxy: false })
  s.seats.follow(taken[0], outOf().out)
  assert.equal(mixed(s), 0)
  assert.equal(groupsOf(s, keyOf(1)), 1)
})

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
