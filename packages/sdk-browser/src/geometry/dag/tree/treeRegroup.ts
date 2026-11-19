/**
 * THE PLACEMENT TREE'S GROUPS KEPT TO THE CELLS A PARTITION STREAMS IN (`../placement/placementTree.ts`).
 *
 * The tree seats its members once, in the order of the full build (`placementOrder`: a partition's
 * rows by their cell), and a growth appends; but a partition's rows are sized when the session
 * opens, parked, before any cell places them, and the cells that stream in afterwards take rows
 * from each mesh's free list (`../../partition/rows.ts`, last in, first out). So a group of
 * `TREE_SPAN` member slots holds rows of one mesh that whatever cells came took, anywhere in what
 * the streaming holds — a mesh with a few rows a cell has its groups spread over many cells — and
 * its refitted box spans them all: a frustum keeps it, a ray crossing the streets enters it and
 * tests every member's box, whatever lies near the ray.
 *
 * Here a row its cell placed — taken back by the cut (its root no longer parked), lying in a cell
 * (`cellOf`) — joins a group of its cell, by trading its member slot with a parked row's: its own
 * group where no other cell's member lives in it; else the group its cell fills now (`homes`), while
 * it has a parked row to trade and no other cell moved in; else a group none of whose members is
 * drawn, which its cell claims. Where none is left the row stays where it is: a group is never other
 * than one of the tree's own, and only the slots of two members trade. The order words of the slots
 * traded go up and both groups are fitted again (`../tree/treeFollow.ts`), before the next cut and the
 * next ray read the tree: a group's box then holds the cell its members lie in.
 *
 * Only parked rows of a partition are traded away — a row no cell holds now, or one of a cell: never
 * a placement of a loaded model, whose seat is its own on the Morton curve. Cost, for a row taken
 * back: a scan of its group, and of the group its cell fills; for a group claimed, the groups read
 * from a cursor, the whole tree once a fit at most.
 */
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { TREE_SPAN, type PlacementTree } from '../placement/placementTree.ts'
import { cellOf, type Ordered } from '../placement/placementOrder.ts'
import type { PackedDag } from '../types.ts'

/** What the regrouping reads of the packing, live: its placements' sources and whether each root is parked. */
type RegroupSource = Pick<PackedDag, 'worldSources' | 'rootNodes'>

/** Where a regrouping writes what it traded: the member slots whose order word changed, and the groups to fit again. */
type RegroupOut = { slots: { mark(slot: number): void }; groups: Set<number> }

/** What a group holds beside a member, for that member's cell (`holds`). */
const ALONE = 0,
  WITH = 1,
  FOREIGN = 2

/** The group a cell fills: the groups it claimed, and the one it fills now. */
type Home = { groups: number[]; open: number }

/** The regrouping of `tree`'s members over the packing `packed`: `regroup(w, out)` for each placement whose group fits again, after `begin()`
 *  at each fit. */
export function createTreeRegroup(packed: RegroupSource, tree: PlacementTree) {
  const homes = new Map<number, Home>()
  let cursor = 0,
    exhausted = false
  const roots = () => packed.worldSources as readonly Ordered[]
  const drawn = (w: number) => packed.rootNodes[w] !== NO_INDEX
  /** The live members of group `g` reach this slot. */
  const end = (g: number) => Math.min(tree.count, (g + 1) * TREE_SPAN)

  /** What group `g` holds beside `w` for cell `cell`: `ALONE`, no other member drawn; `WITH`, every other drawn member lies in the cell;
   *  `FOREIGN`, one lies elsewhere. */
  function holds(g: number, cell: number, w: number) {
    const sources = roots()
    let held = ALONE
    for (let s = g * TREE_SPAN, last = end(g); s < last; s++) {
      const m = tree.order[s]
      if (m === NO_INDEX || m === w || !drawn(m)) continue
      if (cellOf(sources, m) !== cell) return FOREIGN
      held = WITH
    }
    return held
  }

  /** Whether a member of group `g` is drawn. */
  function anyDrawn(g: number) {
    for (let s = g * TREE_SPAN, last = end(g); s < last; s++) {
      const m = tree.order[s]
      if (m !== NO_INDEX && drawn(m)) return true
    }
    return false
  }

  /** Whether placement `p` may trade its slot away: parked, and a row of a partition (`PlacementRows.cells`) that lies in no cell now or in one
   *  of its cells, not a loaded model's row nor the copy of a model's one cell. */
  function tradable(p: number) {
    if (drawn(p)) return false
    const placement = roots()[p]?.placement
    if (!placement?.rows.cells) return false
    return !placement.rows.cells[placement.index] || cellOf(roots(), p) !== undefined
  }

  /** The first slot of group `g` whose member may trade it away, -1 for none. */
  function spare(g: number) {
    for (let s = g * TREE_SPAN, last = end(g); s < last; s++) {
      const m = tree.order[s]
      if (m !== NO_INDEX && tradable(m)) return s
    }
    return -1
  }

  /** The group `g` claimed for `cell`, the one it fills from now on. */
  function claim(cell: number, g: number) {
    let home = homes.get(cell)
    if (!home) homes.set(cell, (home = { groups: [], open: 0 }))
    let at = home.groups.indexOf(g)
    if (at < 0) at = home.groups.push(g) - 1
    home.open = at
  }

  /** A slot in a group of `cell` that a member may trade away: the groups it claimed, from the one it fills, those another cell moved
   *  into dropped; -1 for none. */
  function homeSlot(cell: number, w: number) {
    const home = homes.get(cell)
    if (!home) return -1
    for (let tried = 0; tried < home.groups.length;) {
      if (home.open >= home.groups.length) home.open = 0
      const g = home.groups[home.open]
      if (holds(g, cell, w) === FOREIGN) {
        home.groups.splice(home.open, 1)
        continue
      }
      const s = spare(g)
      if (s >= 0) return s
      home.open++
      tried++
    }
    if (!home.groups.length) homes.delete(cell)
    return -1
  }

  /** A slot of a group none of whose members is drawn, read from the cursor on, claimed for `cell`; -1 once every group was read this fit. */
  function freeSlot(cell: number) {
    const groups = Math.ceil(tree.count / TREE_SPAN)
    for (let read = 0; !exhausted && read < groups; read++) {
      const g = cursor
      cursor = cursor + 1 < groups ? cursor + 1 : 0
      if (anyDrawn(g)) continue
      const s = spare(g)
      if (s < 0) continue
      claim(cell, g)
      return s
    }
    exhausted = true
    return -1
  }

  /** Placement `w` traded into slot `to`: the member there takes `w`'s slot. */
  function trade(w: number, to: number, out: RegroupOut) {
    const from = tree.slot[w],
      p = tree.order[to]
    tree.order[from] = p
    tree.order[to] = w
    tree.slot[p] = from
    tree.slot[w] = to
    out.slots.mark(from)
    out.slots.mark(to)
    out.groups.add(Math.floor(from / TREE_SPAN))
    out.groups.add(Math.floor(to / TREE_SPAN))
  }

  return {
    /** A fit starts: the free groups may be read again. */
    begin() {
      exhausted = false
    },
    /** Placement `w`, whose group fits again, joins a group of its cell where it is drawn and lies in one (see the module). */
    regroup(w: number, out: RegroupOut) {
      const from = w < tree.slot.length ? tree.slot[w] : NO_INDEX
      if (from === NO_INDEX || from >= tree.count || !drawn(w)) return
      const cell = cellOf(roots(), w)
      if (cell === undefined) return
      const g = Math.floor(from / TREE_SPAN),
        held = holds(g, cell, w)
      // Already beside its cell's other rows.
      if (held === WITH) return
      // Into the group its cell fills; else, alone in its own, that group is its cell's; else a free group.
      let to = homeSlot(cell, w)
      if (to < 0 && held === ALONE) {
        claim(cell, g)
        return
      }
      if (to < 0) to = freeSlot(cell)
      if (to >= 0 && Math.floor(to / TREE_SPAN) !== g) trade(w, to, out)
    },
  }
}

export type TreeRegroup = ReturnType<typeof createTreeRegroup>
