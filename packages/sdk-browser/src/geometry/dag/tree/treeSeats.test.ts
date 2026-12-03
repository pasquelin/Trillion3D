// The placement tree seats a partition's rows by the cell they lie in: the rows are seated parked, before any cell places
// them, and the cells take them from a last-in-first-out free list; each row a cell places sits in a group its cell holds,
// whatever its place in the numbering, so a group's box holds one cell — not rows strewn over the whole streamed ring,
// which a frustum keeps and every ray enters. On a generated field, its rows parked as a session opens them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setRowCell } from '../../partition/rowCells.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import { TREE_SPAN } from '../placement/placementTree.ts'
import {
  groupKeys,
  groupsOf,
  keyOf,
  leave,
  mixed,
  permutation,
  place,
  streamed,
  outOf,
} from './treeSeats.fixture.ts'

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
