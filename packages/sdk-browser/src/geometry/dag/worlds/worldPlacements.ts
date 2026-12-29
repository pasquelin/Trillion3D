/**
 * WHERE EACH PLACEMENT OF THE WORLD LIES, AND WHAT EACH CELL AND CELL FILE WAITS ON.
 *
 * A placement row that takes a cell's node — a cell placed — or gives it back — a cell left — tells
 * the cut which HLOD 0 cell and which cell file it lies in, and whether its file's main cell is
 * wished (`place`): its link (`setLink`, `worldLinks.ts`) and its file's counts — the HLOD 0 cell
 * its file lies in with them (`worldFiles.ts`) — follow. A row whose root the cut does not hold
 * yet counts in its cell and its file as a placement not resident (`waitRow`). A row of an HLOD
 * cell's instanced actor (`ACTOR_ROW`, `../../hlod/hlodRows.ts`) lies in that cell, in no file,
 * and counts in its actor's readiness.
 *
 * Readiness is counted by difference, moved by the residency changes the cut receives
 * (`residency`): per HLOD cell and instance, its actor's roots not resident and its actor's rows
 * not placed or not resident (`missing`) and, for an HLOD 0 cell, its placements not resident
 * (`unready`) — a row, linked whose root cover is not, or waiting for its root —; per file, the
 * same of its own placements. A root given up for good stands as a resident one (`rootStands`):
 * its bytes never come, so the cell loads the rest. An actor's own roots so given up are
 * counted apart (`refused`): that actor has a hole where they lie, and one all of whose roots are
 * given up, with no row, draws nothing, so no cell file is held under it (`worldReady.ts`,
 * `drawsNothing`). Those are the actor's own roots alone: an actor row's hole is its own mesh's,
 * which the file's placement of that mesh shows alike, so its root stands as resident and the file
 * stays held. A placement is counted again once a residency at most: its pages moving together
 * count it once. What moved marks its cell — its parent too, for an actor's roots and rows, whose
 * load counts them — to be switched again (`Marks`).
 */
import type { PageResidency, ResidencyChanges } from '../../../gpu/core/selection.ts'
import type { DagRoot, PackedDag } from '../types.ts'
import { byteLengths } from '../../../../../math/src/sequence/byteLengths.ts'
import { rootOfPacked } from '../../selection/placements.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import {
  comesLate,
  LATE_ROOTS,
  ACTOR_ROW,
  checkLinkCell,
  LINK_WORDS,
  setLink,
  type PackedWorld,
} from './worldLinks.ts'
import type { WorldFiles } from './worldFiles.ts'
import {
  rootRanks,
  ROOT_STATE,
  createTables,
  type Marks,
  type Tables,
} from './worldPlacementTables.ts'

/** What root page `page` is in `rows` (`ROOT_STATE`): resident, given up for good (`refused`), or
 *  missing. */
function rootStateIn(rows: PageResidency, page: number) {
  if (rows.flag(page) !== 0) return ROOT_STATE.resident
  return (rows.refused?.(page) ?? 0) !== 0 ? ROOT_STATE.refused : ROOT_STATE.missing
}

/** Whether root page `page` stands in `rows`: resident, or given up for good — its bytes never
 *  come, so no cell waits for it and the cell loads the rest, as the cut's readiness lets the rest
 *  of its group draw (`../../cut/readiness.ts`, `stands`). */
const rootStands = (rows: PageResidency, page: number) =>
  rootStateIn(rows, page) !== ROOT_STATE.missing

/** Whether every root of placement `w`'s cover stands in the rows last received (`rootStands`): a
 *  primitive without its group structure is all roots. */
function coverResident(t: Tables, w: number) {
  const { rows } = t
  if (!rows) return false
  const { structure, pageBase: base, pageCount: count } = t.packed.cutLinks[w]
  if (structure) {
    for (const root of structure.roots) if (!rootStands(rows, base + root)) return false
    return true
  }
  for (let page = base; page < base + count; page++) if (!rootStands(rows, page)) return false
  return true
}

/** The cell slot placement `w` counts in, -1 for none: an actor's row of an instance not packed
 *  counts in none. */
function linkedAt(t: Tables, w: number) {
  const { links, cells } = t.world
  const h = links[w * LINK_WORDS],
    k = links[w * LINK_WORDS + 1]
  return h === NO_INDEX || k === NO_INDEX ? -1 : k * cells + (h & ~ACTOR_ROW)
}

/** Cell slot `at` gains `by` placements not resident: a row of its actor (`actor`) in its actor's
 *  readiness — its parent's load counts it —, any other in the cell's. */
function notResident(t: Tables, at: number, actor: boolean | number, by: number) {
  if (!actor) {
    t.unready[at] += by
    t.marks.mark(at)
    return
  }
  t.missing[at] += by
  t.marks.markWithParent(at)
}

/** Placement `w`'s roots counted again, once a residency: its cell's and its file's readiness
 *  moved with them. */
function recount(t: Tables, w: number) {
  const at = linkedAt(t, w),
    g = t.fileOf[w]
  if ((at < 0 && g < 0) || t.recountedAt[w] === t.residencies) return
  t.recountedAt[w] = t.residencies
  const now = coverResident(t, w) ? 1 : 0
  if (t.covered[w] === now) return
  t.covered[w] = now
  if (at >= 0) notResident(t, at, t.actorOf[w], now ? -1 : 1)
  if (g >= 0) t.files.count(g, 0, 0, now ? -1 : 1)
}

/** Packed page `page`'s flags moved — resident, or given up for good —, or may have: an actor's
 *  root counts in its cell's actor not resident while it is missing, and among its roots given up
 *  while it is refused. */
function pageMoved(t: Tables, page: number) {
  const w = rootOfPacked(t.packed.pageIndex, page)
  if (w < 0) return
  const at = t.actorSlot[w]
  if (at < 0) return void recount(t, w)
  const states = t.rootState[w]
  if (!states) return
  const root = t.rootAt[at % t.world.cells]![page - t.packed.cutLinks[w].pageBase]
  if (root < 0) return
  const now = rootStateIn(t.rows!, page),
    was = states[root]
  if (was === now) return
  states[root] = now
  t.missing[at] += (now === ROOT_STATE.missing ? 1 : 0) - (was === ROOT_STATE.missing ? 1 : 0)
  t.refused[at] += (now === ROOT_STATE.refused ? 1 : 0) - (was === ROOT_STATE.refused ? 1 : 0)
  t.marks.markWithParent(at)
}

/** Actor `w`, whose records came with its cell, takes its slots: its roots count from now on, as the
 *  rows last received say, in place of the one it was missing by (`LATE_ROOTS`). */
function actorSeated(t: Tables, w: number) {
  const { world, packed } = t,
    at = t.actorSlot[w],
    cell = at % world.cells
  if (t.rootState[w] || !comesLate(world, packed.worldSources[w] as DagRoot)) return
  if (!t.rootAt[cell]) {
    t.rootAt[cell] = rootRanks(packed, w)
    world.roots[cell] = t.rootAt[cell].reduce((sum, root) => sum + (root < 0 ? 0 : 1), 0)
  }
  t.rootState[w] = new Uint8Array(world.roots[cell])
  t.missing[at] += world.roots[cell] - LATE_ROOTS
  t.marks.markWithParent(at)
  if (!t.rows) return
  const { pageBase, pageCount } = packed.cutLinks[w]
  for (let page = pageBase; page < pageBase + pageCount; page++) pageMoved(t, page)
}

/** Actor `w` left its slots, its records with its cell: it is missing by one root again. */
function actorLeft(t: Tables, w: number) {
  const states = t.rootState[w],
    at = t.actorSlot[w],
    cell = at % t.world.cells
  if (!states || !comesLate(t.world, t.packed.worldSources[w] as DagRoot)) return
  t.missing[at] += LATE_ROOTS
  for (const state of states) {
    if (state === ROOT_STATE.missing) t.missing[at]--
    if (state === ROOT_STATE.refused) t.refused[at]--
  }
  t.rootState[w] = t.rootAt[cell] = undefined
  t.world.roots[cell] = LATE_ROOTS
  t.marks.markWithParent(at)
}

/** The rows' flags `next` reach the cut, changed at `changes` (every page without): the
 *  readiness follows. */
function residency(t: Tables, next: PageResidency, changes?: ResidencyChanges) {
  t.rows = next
  t.residencies++
  const moved = (page: number) => pageMoved(t, page)
  if (changes)
    for (let i = 0; i < changes.count; i++)
      if (next.placed) next.placed(changes.pages[i], moved)
      else moved(changes.pages[i])
  else for (let page = 0; page < next.length; page++) moved(page)
}

/** What placement `w` counted in its cell and its file is taken off; the slot of the file it lies
 *  in from now on (`file` of `instance`), the one it stays in kept, -1 for none. */
function leave(t: Tables, w: number, instance: number, file: number) {
  const { files, covered, fileOf, mainOf, actorOf } = t
  const before = linkedAt(t, w),
    was = fileOf[w],
    key = file >= 0 && instance < t.world.instances ? files.key(file, instance) : -1,
    stays = was >= 0 && files.keyOf(was) === key
  if (before >= 0 && !covered[w]) notResident(t, before, actorOf[w], -1)
  if (was >= 0) files.part(was, w, mainOf[w], 1 - covered[w])
  if (was >= 0 && !stays) files.close(was)
  return stays ? was : key >= 0 ? files.open(key) : -1
}

/** Placement `w` lies in HLOD 0 cell `cell` and in cell file `file` of the chain's instance
 *  `instance` now — or is a row of cell `cell`'s actor (`actor`), in no file —, or in none
 *  (`-1`), its file's main cell wished (`main`) or not: what it counted moves with it. The file
 *  it stays in keeps its slot. */
function place(
  t: Tables,
  w: number,
  cell: number,
  instance: number,
  file: number,
  main: boolean,
  actor: boolean,
) {
  const { files, world, covered, fileOf, mainOf, actorOf } = t
  // An actor's cell is its own, whatever its row lies in; a cell a placement cannot lie in is
  // refused before anything is counted.
  if (w >= t.slots || t.actorSlot[w] >= 0) return
  checkLinkCell(world, w, cell, actor)
  const g = leave(t, w, instance, file)
  if (setLink(world, w, cell, instance, g < 0 ? NO_INDEX : g, actor)) t.movedLinks.mark(w)
  fileOf[w] = g
  mainOf[w] = main ? 1 : 0
  actorOf[w] = actor ? 1 : 0
  const at = linkedAt(t, w)
  covered[w] = (at >= 0 || g >= 0) && coverResident(t, w) ? 1 : 0
  if (at >= 0 && !covered[w]) notResident(t, at, actor, 1)
  if (g >= 0) files.join(g, w, at, mainOf[w], 1 - covered[w])
}

/** What a row counted before in its cell (or actor) and its file, taken off. */
function unwait(t: Tables, before: readonly [number, number, boolean] | undefined) {
  if (!before) return
  if (before[0] >= 0) notResident(t, before[0], before[2], -1)
  if (before[1] >= 0) t.files.wait(before[1], -1)
}

/** Row `index` of the row list `key`, whose root the cut does not hold yet, lies in HLOD 0 cell
 *  `cell` and cell file `file` of instance `instance` — or is a row of cell `cell`'s actor
 *  (`actor`) —, or in none (`-1`, its root held or the row left): until then it counts in that
 *  cell, or that actor, and that file as a placement not resident. */
function waitRow(
  t: Tables,
  key: object,
  index: number,
  cell: number,
  instance: number,
  file: number,
  actor: boolean,
) {
  let rowsOf = t.waiting.get(key)
  const before = rowsOf?.get(index),
    packedHere = instance < t.world.instances,
    at = cell >= 0 && cell < t.world.cells && packedHere ? instance * t.world.cells + cell : -1,
    owner = file >= 0 && packedHere ? t.files.key(file, instance) : -1
  const same = before?.[2] === actor && before[1] === owner && before[0] === at
  if (same || (!before && at < 0 && owner < 0)) return
  unwait(t, before)
  if (at < 0 && owner < 0) return void rowsOf?.delete(index)
  if (!rowsOf) t.waiting.set(key, (rowsOf = new Map()))
  rowsOf.set(index, [at, owner, actor])
  if (at >= 0) notResident(t, at, actor, 1)
  if (owner >= 0) t.files.wait(owner, 1)
}

/** The links and readiness of `world`'s placements in `packed`, its files counted in `files`. */
export function createWorldPlacements(
  packed: PackedDag,
  world: PackedWorld,
  files: WorldFiles,
  marks: Marks,
) {
  const t = createTables(packed, world, files, marks)
  return {
    missing: t.missing,
    refused: t.refused,
    unready: t.unready,
    movedLinks: t.movedLinks,
    actorSeated: (w: number) => actorSeated(t, w),
    actorLeft: (w: number) => actorLeft(t, w),
    residency: (next: PageResidency, changes?: ResidencyChanges) => residency(t, next, changes),
    place: (w: number, cell: number, instance = 0, file = -1, main = false, actor = false) =>
      place(t, w, cell, instance, file, main, actor),
    waitRow: (
      key: object,
      index: number,
      cell: number,
      instance: number,
      file = -1,
      actor = false,
    ) => waitRow(t, key, index, cell, instance, file, actor),
    /** Bytes of its host tables. */
    get hostBytes() {
      return byteLengths(
        t.actorSlot,
        ...t.rootState.filter((states) => states !== undefined),
        t.missing,
        t.refused,
        t.unready,
        t.covered,
        t.recountedAt,
        t.fileOf,
        t.mainOf,
        t.actorOf,
        t.movedLinks,
      )
    },
  }
}
