/**
 * THE INDEX OF THE HLOD CELLS, READ AS THE SOURCES REACH IT (docs/FORMAT.md, World HLOD, version 41).
 *
 * The table names the top pages of the index, each page the pages under it or the entries of its
 * cells (`worldRootsIndex.ts`). A page says where its cells are needed: within `range` metres of
 * `bounds`, by the loading ranges of the cook. A walk (`near`) asks for each page not read that the
 * sources may reach as the settings stand, and closes each one past its keep radius that no cell held
 * needs: what is held follows the view, never the world.
 *
 * A page is asked for wherever the cells' own tests may wish a cell of it
 * (`StreamingSource.meets`, `hlodPulls.ts`, `../partition/plan.ts`), never later:
 * - its distance is taken on the ground, the up axis dropped, whatever its grids: no longer than the
 *   distance in 3D a grid that does not lie flat is tested by;
 * - its reach is that of the sources (`StreamingSource.farthest`) on the grids the cook gave a range
 *   no longer than the page's — those its cells may lie on —: the scale, the radius fixed or longer,
 *   the forced level that sends the main grids as far as the farthest of HLOD 0 are all in it;
 * - on a grid whose wished cells pull in the coarser ones, it goes farther by all they pull past them
 *   (`CoarserPull.reach`);
 * - the eyes are in the cells' frame, as the cells' tests read them.
 * A page reached everywhere — the actors always loaded — is always held. The cook has a cell's page
 * reach wherever the pages of the cells under it do (`cell_index.rs`); and as the pages arrive in any
 * order, a cell whose page is read is open only with the one over it (`createOpenCells`).
 *
 * Cost: per walk, O(pages met) and O(cells held · levels); held, the entries of the pages open.
 */
import type {
  WorldRootsEntry,
  WorldRootsSlot,
} from '../../../../sdk-core/src/manifest/worldRootsIndex.ts'
import type { PartitionGrid } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import type { CoarserPull } from '../partition/coarser.ts'
import { keepRadius, sourcesDistance } from '../partition/reach.ts'
import type { StreamingSource } from '../partition/source.ts'

/** A page of the index: what names it and, once read, the pages it lists and its cells' entries.
 *  `gone` once the page that lists it closed: another is made of its slot when that one is read again. */
export type HlodIndexPage = {
  slot: WorldRootsSlot
  gone?: boolean
  body?: { pages: HlodIndexPage[]; entries: readonly WorldRootsEntry[] }
}

const pageOf = (slot: WorldRootsSlot): HlodIndexPage => ({ slot })

/** How far the sources reach for the cells of a page needed within `range` metres by the cook, whose
 *  grids had the ranges `cooked`. */
function createReach(
  grids: readonly PartitionGrid[],
  pulls: readonly (CoarserPull | null)[],
  source: Pick<StreamingSource, 'farthest'>,
) {
  // A page may write a grid's range while the world runs: the cook's are those of the open.
  const cooked = grids.map(({ range }) => range)
  return (range: number) => {
    if (range === Infinity) return Infinity
    let reach = 0
    for (let at = 0; at < grids.length; at++)
      if (cooked[at] <= range)
        reach = Math.max(reach, source.farthest(grids[at]) + (pulls[at]?.reach ?? 0))
    return reach
  }
}

/** The cells of the pages read, each open while the cell over it is: a page read before its cells'
 *  parents' waits for them, and a cell that closes closes those in it, back with it. */
function createOpenCells() {
  const entries = new Map<number, WorldRootsEntry>(),
    /** Every cell read, open or not, by its parent. */
    under = new Map<number, Set<WorldRootsEntry>>()
  const enter = (entry: WorldRootsEntry) => {
    const { cell, parent } = entry
    if (entries.has(cell) || (parent >= 0 && !entries.has(parent))) return
    entries.set(cell, entry)
    under.get(cell)?.forEach(enter)
  }
  const leave = (cell: number, closed: (cell: number) => void) => {
    if (!entries.delete(cell)) return
    closed(cell)
    under.get(cell)?.forEach((child) => leave(child.cell, closed))
  }
  return {
    entries: entries as ReadonlyMap<number, WorldRootsEntry>,
    /** A page of the cells `read` opened. */
    add(read: readonly WorldRootsEntry[]) {
      for (const entry of read) entryOf(under, entry.parent, () => new Set()).add(entry)
      read.forEach(enter)
    },
    /** The page of the cells `read` closed, each cell that was open told `closed`. */
    drop(read: readonly WorldRootsEntry[], closed: (cell: number) => void) {
      for (const entry of read) {
        const siblings = under.get(entry.parent)!
        siblings.delete(entry)
        if (!siblings.size) under.delete(entry.parent)
      }
      for (const { cell } of read) leave(cell, closed)
    },
  }
}

/** The cells held and every cell over them (`keep`), of `entries`, and whether a page may close: none
 *  of them is of a page open under it, itself included (`idle`). */
function createKept(entries: ReadonlyMap<number, WorldRootsEntry>) {
  const kept = new Set<number>()
  const idle = ({ body }: HlodIndexPage): boolean =>
    !body || (body.entries.every(({ cell }) => !kept.has(cell)) && body.pages.every(idle))
  return {
    keep(cells: Iterable<number>) {
      kept.clear()
      for (const cell of cells)
        for (let at = cell; at >= 0 && !kept.has(at); at = entries.get(at)!.parent) kept.add(at)
    },
    idle,
  }
}

/** The index under the table's `slots`, no page read, of cells on `grids` whose wished ones pull in
 *  others as `pulls` say, followed by `source`. */
export function createHlodIndex(
  slots: readonly WorldRootsSlot[],
  grids: readonly PartitionGrid[],
  pulls: readonly (CoarserPull | null)[],
  source: Pick<StreamingSource, 'farthest' | 'others'>,
) {
  const top = slots.map(pageOf),
    { entries, add, drop } = createOpenCells(),
    reachOf = createReach(grids, pulls, source),
    away = new Float64Array(1)
  const { keep, idle } = createKept(entries)
  const close = (page: HlodIndexPage, closed: (cell: number) => void) => {
    const { body } = page
    if (!body) return
    page.body = undefined
    drop(body.entries, closed)
    for (const under of body.pages) {
      under.gone = true
      close(under, closed)
    }
  }
  return {
    /** The entries of the cells open, by their ranks: never one without those over it. */
    entries,
    /** `page` is read: the slots it lists, and the entries. Nothing for one read already, or whose
     *  own was closed while it was on its way. */
    open(
      page: HlodIndexPage,
      read: { slots: readonly WorldRootsSlot[]; entries: readonly WorldRootsEntry[] },
    ) {
      if (page.body || page.gone) return
      page.body = { pages: read.slots.map(pageOf), entries: read.entries }
      add(read.entries)
    },
    /** Walks the pages from the camera's `eye` and the sources' own, in the cells' frame: each page
     *  reached and not read is told `unread`; each past its keep radius with neither a cell of `held`
     *  nor one over it closes, its cells told `closed`. One kept has the pages under it walked, which
     *  lie no nearer and may close. */
    near(
      eye: ArrayLike<number>,
      held: Iterable<number>,
      unread: (page: HlodIndexPage) => void,
      closed: (cell: number) => void,
    ) {
      keep(held)
      const stack = [...top]
      for (let page = stack.pop(); page; page = stack.pop()) {
        const reach = reachOf(page.slot.range)
        sourcesDistance(away, 0, page.slot.bounds, eye, source.others)
        if (away[0] > keepRadius(reach) && idle(page)) close(page, closed)
        else if (page.body) appendAll(stack, page.body.pages)
        else if (away[0] <= reach) unread(page)
      }
    },
  }
}
