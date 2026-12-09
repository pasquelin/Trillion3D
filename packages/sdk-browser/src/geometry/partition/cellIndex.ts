/**
 * THE CELL INDEX OF A PARTITIONED SCENE, READ AS THE VIEW REACHES IT. The cook cut the
 * cells' records into pages (`partition/pages.rs`), each the cells of one region of space, under
 * index pages; the root names the top ones, each boxed at the declared poses. Before its first
 * frame the runtime reads that root and the pages on the first camera's way (`cells.ts`, `prime`).
 * A frame walks the pages from it: a page whose box, where the parents its cells hang under stand
 * now (`boxes.ts`, `around`), meets its sphere is read — decoded in the pool and
 * opened within the one integration budget (`cells.ts`) — then its pages are walked, or its cells
 * tested. A page past the keep sphere with no cell placed is closed again: the index holds the
 * pages the view reached, never the world's, and a frame's work follows what its sphere holds.
 */
import type { readCellPage, TableCell } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import type { TableSlot } from '../../../../sdk-core/src/scene/core/tablePages.ts'
import type { StreamPage } from '../streaming/types.ts'
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import type { CellBoxes, Declared } from './boxes.ts'
import { sourcesDistance } from './reach.ts'
import type { SourceEyes } from './source.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** A page of the index: its file, its boxes, and once opened the pages it lists or its cells. */
export type IndexPage = Declared & {
  slot: StreamPage
  body: { pages: IndexPage[] } | { cells: number[] } | null
}
/** A cell the index holds: its record, its file's address, the bounds its grid cell and its
 *  HLOD 0 cell — none for objects in no layer — stream by, as declared, carried where the parents
 *  its nodes hang under stand now, and its content's box once asked (`content`). */
type Cell = TableCell & { squareBox: Declared; leafBox: Declared | null; contentBox?: Declared }
/** A page's body as the pool reads it. */
export type PageBody = ReturnType<typeof readCellPage>

/** What the index keeps: the cells it holds, the pages it opened and the files it let go. */
interface Index {
  base: string
  boxes: CellBoxes
  cells: Map<number, Cell>
  top: IndexPage[]
  opened: number
  forgotten: string[]
  /** Where the walk meets `cell` from `eye`: the bounds its grid cell streams by and those of its
   *  HLOD 0 cell — none for objects in no layer —, where the parents its nodes hang under carried
   *  them (a page's box and a cell's boxes follow a moved parent, so do the bounds its cells
   *  stream by), and the distance to the nearest of both (`reach`) — a cell is met while either
   *  grid could stream it. */
  met: { reach: number; square: ArrayLike<number>; leaf: ArrayLike<number> | null }
  /** The distances the walk reads, written in place (`sourcesDistance`): a page's (`PAGE`), and a
   *  cell's bounds its grid cell and its HLOD 0 cell stream by (`SQUARE`, `LEAF`). */
  distances: Float64Array
  /** The pages a walk has still to meet, written over at each walk; a page met is let go of in
   *  its slot. */
  stack: (IndexPage | undefined)[]
  /** What the last walk tested (`CellIndex.near`), written over at each walk. */
  tested: { pages: number; cells: number }
}

const pageOf = (base: string, { page, bounds, parents }: TableSlot): IndexPage => ({
  slot: { ...page, url: new URL(page.url, base).href },
  declared: bounds,
  parents,
  box: new Float64Array(BOX_VALUES),
  written: -1,
  body: null,
})

/** The file of a cell the index holds, as the catalogue takes it. */
const fileOf = (s: Index, cell: number): StreamPage => {
  const { url, bytes, sha256 } = s.cells.get(cell)!
  return { url, bytes, sha256 }
}

/** Where a walk writes the distance of a page, and of a cell's two bounds (`Index.distances`). */
const PAGE = 0,
  SQUARE = 1,
  LEAF = 2

const measure = (
  s: Index,
  { squareBox, leafBox }: Cell,
  eye: ArrayLike<number>,
  others: SourceEyes | undefined,
) => {
  const { met, boxes, distances } = s
  met.square = boxes.around(squareBox)
  met.leaf = leafBox && boxes.around(leafBox)
  sourcesDistance(distances, SQUARE, met.square, eye, others)
  met.reach = distances[SQUARE]
  if (met.leaf) {
    sourcesDistance(distances, LEAF, met.leaf, eye, others)
    met.reach = Math.min(met.reach, distances[LEAF])
  }
  return met
}

/** Whether `page` holds no cell of `held`: loops, not callbacks, as a walk asks it of each page it
 *  keeps past its reach, each frame. */
const idle = (page: IndexPage, held: Held): boolean => {
  const body = page.body
  if (!body) return true
  if ('pages' in body) {
    for (let k = 0; k < body.pages.length; k++) if (!idle(body.pages[k], held)) return false
  } else for (let k = 0; k < body.cells.length; k++) if (held.has(body.cells[k])) return false
  return true
}

const close = (s: Index, page: IndexPage) => {
  const body = page.body
  if (!body) return
  s.opened--
  page.body = null
  if ('pages' in body)
    for (const below of body.pages) {
      s.forgotten.push(below.slot.url)
      close(s, below)
    }
  else
    for (const cell of body.cells) {
      s.forgotten.push(s.cells.get(cell)!.url)
      s.cells.delete(cell)
    }
}

/** Every file the index names now — the root's pages (`roots`), those its opened pages list,
 *  their cells' files —: what a session's catalogue holds at open, the index kept from a session
 *  before included, whose opened pages its prime walks no more. */
const named = (s: Index, roots = true) => {
  const out: StreamPage[] = [],
    walk = [...s.top],
    tops = roots ? undefined : new Set(s.top)
  for (let page = walk.pop(); page; page = walk.pop()) {
    if (!tops?.has(page)) out.push(page.slot)
    if (!page.body) continue
    if ('pages' in page.body) appendAll(walk, page.body.pages)
    else for (const cell of page.body.cells) out.push(fileOf(s, cell))
  }
  return out
}

/** Opens `page` on its decoded `body`; returns the files it names, which the catalogue takes. */
const openPage = (s: Index, page: IndexPage, body: PageBody): StreamPage[] => {
  s.opened++
  if (body.pages) {
    const pages = body.pages.map((below) => pageOf(s.base, below))
    page.body = { pages }
    return pages.map((below) => below.slot)
  }
  // A cell is its cook's rank, whatever page opens first: the world roots name it so.
  const ids = body.cells.map((record, at) => {
    const url = new URL(record.url, s.base).href
    const id = body.first + at
    const parents = record.parents.flatMap(([rank]) => (rank === null ? [] : [rank]))
    const carried = (declared: ArrayLike<number>): Declared => ({
      declared,
      parents,
      box: new Float64Array(BOX_VALUES),
      written: -1,
    })
    s.cells.set(id, {
      ...record,
      url,
      squareBox: carried(record.bounds),
      leafBox: record.hlod && carried(record.hlod[1]),
    })
    return id
  })
  page.body = { cells: ids }
  return ids.map((id) => fileOf(s, id))
}

/** What a walk asks whether it holds a cell, visits a cell with, and tells a page not yet opened
 *  to (`CellIndex.near`). */
type Held = { has(cell: number): boolean }
type Visit = (cell: number, square: ArrayLike<number>, leaf: ArrayLike<number> | null) => void
type Unread = (page: IndexPage, distance: number) => void

/** Walks the pages from the root, its arguments named, never a rest, its pages on the index's
 *  stack and counted in its record (`tested`): a walk each frame makes nothing. See
 *  `CellIndex.near`. */
const walkNear = (
  s: Index,
  eye: ArrayLike<number>,
  radius: number,
  keep: number,
  held: Held,
  visit: Visit,
  unread: Unread,
  others?: SourceEyes,
) => {
  const { tested, stack, top } = s
  tested.pages = tested.cells = 0
  let walking = 0
  for (let k = 0; k < top.length; k++) stack[walking++] = top[k]
  while (walking > 0) {
    const page = stack[--walking]!
    stack[walking] = undefined
    tested.pages++
    sourcesDistance(s.distances, PAGE, s.boxes.around(page), eye, others)
    const away = s.distances[PAGE]
    const body = page.body
    if (away > radius) {
      if (away > keep && idle(page, held)) close(s, page)
    } else if (!body) unread(page, away)
    else if ('pages' in body)
      for (let k = 0; k < body.pages.length; k++) stack[walking++] = body.pages[k]
    else visitCells(s, body.cells, eye, radius, visit, others)
  }
  return tested
}

/** Visits each of `cells`, a region page's, within `radius` of `eye` (`CellIndex.near`), counted
 *  in the walk's record. A function of its own: the walk's pages and its cells, each compiled
 *  whole, call no distance the optimiser left out — a number such a call returns is boxed. */
const visitCells = (
  s: Index,
  cells: readonly number[],
  eye: ArrayLike<number>,
  radius: number,
  visit: Visit,
  others?: SourceEyes,
) => {
  for (let k = 0; k < cells.length; k++) {
    const cell = cells[k]
    s.tested.cells++
    const { reach, square, leaf } = measure(s, s.cells.get(cell)!, eye, others)
    if (reach <= radius) visit(cell, square, leaf)
  }
}

/** What an index under the root's `slots` holds before its first walk: no page opened, no cell. */
const indexOf = (slots: readonly TableSlot[], base: string, boxes: CellBoxes): Index => ({
  base,
  boxes,
  cells: new Map<number, Cell>(),
  top: slots.map((slot) => pageOf(base, slot)),
  opened: 0,
  forgotten: [],
  met: { reach: 0, square: new Float64Array(0), leaf: null },
  distances: new Float64Array(3),
  stack: [],
  tested: { pages: 0, cells: 0 },
})

/** The index under the root's `slots`, whose files lie beside `base`, boxed through `boxes`. */
export function createCellIndex(slots: readonly TableSlot[], base: string, boxes: CellBoxes) {
  const s = indexOf(slots, base, boxes)
  return {
    named: () => named(s),
    /** The files its opened pages list — what it handed the catalogue as it opened them (`open`). */
    listed: () => named(s, false),
    /** The record of a cell the index holds. */
    cell: (cell: number): TableCell => s.cells.get(cell)!,
    /** Where the content of a cell the index holds lies now: the box around its nodes at the
     *  declared poses (`CellBoxes.declaredUnion`), made at the first ask, carried where its parents
     *  stand. */
    content(cell: number) {
      const held = s.cells.get(cell)!
      held.contentBox ??= {
        declared: boxes.declaredUnion(held.parents),
        parents: held.squareBox.parents,
        box: new Float64Array(BOX_VALUES),
        written: -1,
      }
      return boxes.around(held.contentBox)
    },
    /** How many pages the index holds opened, and cells. */
    stats: () => ({ pages: s.opened, cells: s.cells.size }),
    open: (page: IndexPage, body: PageBody): StreamPage[] => openPage(s, page, body),
    /**
     * Walks the pages from the root: visits each cell within `radius` of `eye` — the bounds its
     * grid cell or its HLOD 0 cell streams by, which its page's box holds too (`partition.rs`) —,
     * with how far the first lies, and both bounds where its parents stand (none for objects in
     * no layer), and each page within it not yet opened (`unread`); closes each opened page past
     * `keep` whose cells `held` holds none. Distances are 2D (`boxGroundDistance`), from the
     * nearest eye of the sources when the page's own are given (`others`, `sourcesDistance`).
     * Returns the boxes it tested: the pages it met, and the cells of the region pages it walked —
     * a record the index writes over at the next walk.
     */
    near: (
      eye: ArrayLike<number>,
      radius: number,
      keep: number,
      held: Held,
      visit: Visit,
      unread: Unread,
      others?: SourceEyes,
    ) => walkNear(s, eye, radius, keep, held, visit, unread, others),
    /** The files the pages closed since the last call named: the catalogue lets them go. */
    forgotten() {
      const out = s.forgotten
      s.forgotten = []
      return out
    },
  }
}

export type CellIndex = ReturnType<typeof createCellIndex>
