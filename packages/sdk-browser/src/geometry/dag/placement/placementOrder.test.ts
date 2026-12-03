// The placement tree lays its members side by side whatever the rows hold: a parked row — a hidden
// node, a partition row waiting for its cell — never drops the order back to the rows' own, so its
// groups stay small; and a partition's rows lie by their cell. On generated fields.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementField } from './placementTree.fixture.ts'
import { packDagSelection } from '../pack/pack.ts'
import { createPlacementRows, type PlacementRows } from '../../../placement/rows/rows.ts'
import { setRowCell } from '../../partition/rowCells.ts'
import type { DagRoot } from '../types.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import { maxOf, minOf } from '../../../../../math/src/sequence/lists.ts'

/** The mean extent, over x and z, of the translations each group of 64 members spans. */
function meanGroup(roots: readonly DagRoot[]) {
  const tree = packDagSelection(roots).placementTree!
  let sum = 0,
    groups = 0
  for (let first = 0; first < tree.count; first += 64, groups++) {
    const xs: number[] = [],
      zs: number[] = []
    for (let k = first; k < Math.min(tree.count, first + 64); k++) {
      const t = roots[tree.order[k]].world.elements
      xs.push(t[12])
      zs.push(t[14])
    }
    sum += Math.max(maxOf(xs) - minOf(xs), maxOf(zs) - minOf(zs))
  }
  return sum / groups
}

/** A field of 40² placements 6 m apart, their ranks shuffled: the rows' order is no place's. */
function shuffled() {
  const roots = placementField(40, 6)
  const next = lcgRandom(3)
  for (let k = roots.length - 1; k > 0; k--) {
    const j = Math.floor(next() * (k + 1))
    ;[roots[k], roots[j]] = [roots[j], roots[k]]
  }
  return roots
}

test('a parked placement leaves the tree’s groups side by side', () => {
  const roots = shuffled(),
    side = 39 * 6
  const free = meanGroup(roots)
  roots[17] = { ...roots[17], parked: true }
  assert.equal(meanGroup(roots), free, 'the same order, one row parked')
  assert.ok(free < side / 2, `${free} m a group, the field ${side} m`)
})

test('a partition’s rows lie by their cell', () => {
  const roots = shuffled(),
    rows: PlacementRows = { ...createPlacementRows(roots.length), cells: [] }
  // Each placement a row of its cell: cells of 64 rows, ranks spread across the list.
  roots.forEach((root, w) => {
    const cell = Math.floor(((w * 37) % roots.length) / 64)
    setRowCell(rows, w, { cell, node: w, instance: 0, hlod: cell, proxy: false })
    roots[w] = { ...root, placement: { rows, index: w } }
  })
  const tree = packDagSelection(roots).placementTree!
  const cells = Array.from(tree.order.subarray(0, tree.count), (w) => rows.cells![w]!.cell)
  for (let k = 1; k < cells.length; k++) assert.ok(cells[k] >= cells[k - 1], `member ${k}`)
})

test('the copies of a model’s one cell lie in no cell: side by side, as the other placements', () => {
  const roots = shuffled(),
    rows: PlacementRows = { ...createPlacementRows(roots.length), cells: [] }
  const free = meanGroup(roots)
  // Each placement a copy's row: in no cell file nor HLOD cell (`cellCopies.ts`).
  roots.forEach((root, w) => {
    setRowCell(rows, w, { cell: -1, node: 0, instance: w, hlod: -1, proxy: false })
    roots[w] = { ...root, placement: { rows, index: w } }
  })
  assert.equal(meanGroup(roots), free, 'the order of the placements no cell holds')
})

test('each cell’s rows open a group of their own while a partition’s spare rows last, two placements of a model apart', () => {
  const roots = placementField(40, 6),
    rows: PlacementRows = { ...createPlacementRows(1000), cells: [] }
  // Rows 0..199 placed by cells 0..4 of two placements of one model — the same cell numbers —, twenty rows each, strewn; rows
  // 200..999 spare; the rest a loaded model's.
  roots.forEach((root, w) => {
    if (w >= 1000) return
    roots[w] = { ...root, placement: { rows, index: w } }
    if (w >= 200) return
    const cell = w % 5
    setRowCell(rows, w, { cell, node: w, instance: Math.floor(w / 100), hlod: cell, proxy: false })
  })
  const tree = packDagSelection(roots).placementTree!
  const groups = new Map<string, Set<number>>()
  for (let k = 0; k < tree.count; k++) {
    const at = rows.cells?.[tree.order[k]]
    if (!at) continue
    const key = `${at.instance}:${at.cell}`
    groups.set(key, (groups.get(key) ?? new Set()).add(Math.floor(k / 64)))
  }
  assert.equal(groups.size, 10, 'five cells of each placement')
  const seen = new Set<number>()
  for (const [key, held] of groups) {
    assert.equal(held.size, 1, `${key} in one group`)
    for (const g of held) {
      assert.ok(!seen.has(g), `${key} alone in group ${g}`)
      seen.add(g)
    }
  }
})
