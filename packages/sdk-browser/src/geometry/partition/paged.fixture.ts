import {
  readCellPage,
  RUNGS,
  tablePartition,
  type TableCell,
} from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { createCellBoxes } from './boxes.ts'
import { createCellIndex, type CellIndex, type IndexPage } from './cellIndex.ts'

type Box = readonly number[]
const bits = new DataView(new ArrayBuffer(8))
const hex = (value: number, width: number) => value.toString(16).padStart(width, '0')
/** The sixteen hexadecimal digits of the bits of `value`. */
const f64 = (value: number) => (
  bits.setFloat64(0, value),
  bits.getBigUint64(0).toString(16).padStart(16, '0')
)
let serial = 0

/** The union of `boxes`. */
const union = (boxes: readonly Box[]) =>
  [0, 1, 2, 3, 4, 5].map((axis) => (axis < 3 ? minOf : maxOf)(boxes.map((b) => b[axis])))

/** The core ranks `cells` hang nodes under, each once in rank order, eight hexadecimal digits
 *  each, run together. */
const parentsOf = (cells: readonly TableCell[]) =>
  [...new Set(cells.flatMap((cell) => cell.parents.map(([rank]) => rank)))]
    .filter((rank) => rank !== null)
    .sort((a, b) => a - b)
    .map((rank) => hex(rank, 8))
    .join('')

/** How a test lays the root's rows (`partition/pages/rows.rs`): the side of the first rung and
 *  each mesh's rows at each rung. By default every rung holds every node. */
type Ladder = { cube: number; rows: (mesh: number, total: number, rung: number) => number }

/** The grids' loading ranges a test's partition names (`TablePartition.hlod.grids`, each cell
 *  half its range): the main grid's, then HLOD 0's and HLOD 1's, twice the one below. */
const RANGES = [2000, 4000, 8000]

/** A cell as a test states it: its grid fields, when it gives none, its own (`gridded`). */
export type CellRecord = Omit<TableCell, 'grid' | 'bounds' | 'hlod' | 'main'> & Partial<TableCell>

/** `cell` as the cook writes it, its grid fields its own when the test gives none: its own grid
 *  cell, streaming by its declared `box`, its own HLOD 0 cell, rank `rank`, on the HLOD 0 grid's
 *  finest level, streaming by that box too — the HLOD 0 cell holds its cells' content. */
function gridded(cell: CellRecord, rank: number, box: Box): TableCell {
  const { grid = [0, 0, 0], bounds = box, hlod = [rank, box, 1, 0], main = 0 } = cell
  return { ...cell, grid, bounds, hlod, main }
}

/**
 * The partition of `records` as the cook pages it (`partition/pages.rs`): halved in order down to
 * region pages of `per` cells, under index pages of two, the top one in the root's first slot;
 * each cell boxed at the declared poses, in the root's frame, by `declared`, each page listed with
 * the core parents its cells hang under, the rows laid by `ladder` and the grids' loading `ranges`. `files` holds each page's
 * bytes by name; a slot's fingerprint is a serial number, which no test here verifies.
 */
export function paged(
  records: readonly CellRecord[],
  per: number,
  declared: (cell: CellRecord) => Box = (cell) => cell.parents[0][1],
  ladder: Ladder = { cube: 1, rows: (_, total) => total },
  ranges: readonly number[] = RANGES,
  blocking: readonly number[] = [],
) {
  const files = new Map<string, Uint8Array>()
  const cells = records.map((cell, rank) => gridded(cell, rank, declared(cell)))
  const write = (body: object, box: Box, list: readonly TableCell[]) => {
    const json = JSON.stringify({ version: 13, ...body })
    const sha = hex(++serial, 64)
    files.set(`scene-page-${sha}.json`, new TextEncoder().encode(json))
    return { slot: `${sha}${hex(json.length, 8)}${box.map(f64).join('')}`, box, list }
  }
  type Page = ReturnType<typeof write>
  const build = (from: number, to: number): Page => {
    const list = cells.slice(from, to)
    if (to - from <= per)
      return write({ first: from, cells: list, meshPages: [] }, union(list.map(declared)), list)
    const middle = (from + to) >> 1
    const halves = [build(from, middle), build(middle, to)]
    const body = {
      pages: halves.map((h) => h.slot),
      parents: halves.map((h) => parentsOf(h.list)),
    }
    return write(body, union(halves.map((h) => h.box)), list)
  }
  const totals = new Map<number, number>()
  for (const cell of cells)
    for (const [mesh, nodes] of cell.meshes) totals.set(mesh, (totals.get(mesh) ?? 0) + nodes)
  const top = build(0, cells.length)
  const rungs = (mesh: number, total: number) =>
    Array.from({ length: RUNGS }, (_, rung) => hex(ladder.rows(mesh, total, rung), 8)).join('')
  // Loose grids, each at priority 0, those of the ranks `blocking` blocking (`GRID_BLOCKS`, 1): the
  // main grid, then HLOD level `at - 1`'s; cell files stream on the main grid and on the HLOD 0
  // cells' (`GRID_FILES`, 2).
  const grids = ranges.map(
    (range, at) =>
      f64(range / 2) +
      f64(range) +
      hex(0, 8) +
      hex(Math.max(at - 1, 0), 8) +
      hex((at < 2 ? 2 : 0) | (blocking.includes(at) ? 1 : 0), 8),
  )
  const root = {
    version: 13,
    scheme: 'hashSet' as const,
    flat: true,
    pages: [top.slot, ...Array<string>(7).fill('0'.repeat(168))],
    parents: [parentsOf(top.list), ...Array<string>(7).fill('')],
    meshes: [...totals]
      .sort(([a], [b]) => a - b)
      .map(([m, n]) => hex(m, 8) + hex(n, 8) + rungs(m, n)),
    cube: f64(ladder.cube),
    hlod: { grids, coarser: grids.map(() => null), cells: hex(cells.length, 8) },
  }
  return { partition: tablePartition(root), files, root }
}

/** Opens every page of `index` its walk from `eye` meets within `radius`, reading `files`, level
 *  by level. */
export function openAll(
  index: CellIndex,
  files: ReadonlyMap<string, Uint8Array>,
  eye: ArrayLike<number> = [0, 0, 0],
  radius = Infinity,
) {
  const none = { has: () => false }
  for (let unread: IndexPage[] = [null!]; unread.length;) {
    unread = []
    index.near(
      eye,
      radius,
      Infinity,
      none,
      () => {},
      (page) => void unread.push(page),
    )
    for (const page of unread) {
      const name = page.slot.url.split('/').at(-1)!
      index.open(page, readCellPage(files.get(name)!, name))
    }
  }
}

/** The index of `cells` in region pages of four, every page on the way from `eye` within
 *  `radius` opened, then walked once more: the cells it finds and what it tested. */
export function walked(cells: CellRecord[], eye: ArrayLike<number>, radius: number) {
  const { partition, files } = paged(cells, 4)
  const boxes = createCellBoxes([], new Group(), [])
  boxes.refresh()
  const index = createCellIndex(partition.pages, 'https://cache.test/', boxes)
  openAll(index, files, eye, radius)
  const found: number[] = []
  const tested = index.near(
    eye,
    radius,
    Infinity,
    { has: () => false },
    (cell) => found.push(cell),
    () => {},
  )
  return { index, found, tested }
}
