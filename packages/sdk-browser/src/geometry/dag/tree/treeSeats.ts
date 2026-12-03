/**
 * THE SEATS OF A PARTITION'S ROWS IN THE PLACEMENT TREE (`../placement/placementTree.ts`): each
 * group of `TREE_SPAN` member slots holds the rows of one cell.
 *
 * The tree has one member per row of each mesh's primitive (`../../../placement/roots/roots.ts`),
 * seated once, in the order of the full build (`placementOrder`), and appended in new groups by a
 * growth. A partition's rows are seated parked, before any cell places them (`../../partition/rows.ts`),
 * and the cells that stream in take rows from each mesh's free list in any order. A row's place in
 * its mesh's numbering says nothing of where it lies, and no numbering of a mesh's rows can make a
 * group one cell's: a cell places a few nodes of each of many meshes, and a group is 64 slots. So
 * the tree seats each row its cell places in a group its cell holds, whatever mesh it is of, by
 * trading member slots with a parked row of a partition — the group's box then holds that cell
 * alone, which a frustum or a ray passing elsewhere rejects whole.
 *
 * A row gathers by its key (`seatKey`): its model's placement with its cell, or with its HLOD cell
 * for an HLOD actor's row. Each group knows its owner key, how many of that key's drawn rows it
 * holds, and how many members pin it — a drawn row, or a placement that is no partition's row: a
 * loaded model's keeps its own seat on the Morton curve. A group no one owns and nothing pins, that
 * holds a parked row of a partition, is free, listed once. A row taken back:
 *   stays where its group is its key's; else trades into a group its key owns with a parked row;
 *   else makes its own group its key's, where nothing else pins it; else trades into a free group,
 *   its key's from then on; else — no group free — stays where it is, among other rows, and waits:
 *   the one case a group mixes cells, while the parked rows left do not fill one group.
 * A row parked leaves its key's count; the group whose last row of its key parks is no one's and is
 * free again, whole. The rows waiting are seated again (`retry`) once a group is free, once a row of
 * their key left a group of it — a slot there may be parked —, or once the group they stand in lost
 * its owner. What is held is bounded by the groups and the placements — words and flags a group, a
 * state and two flags a placement, the rows waiting each once, a list of the groups each key owns,
 * gone with its last, the keys and groups a row left since the last retry —, never by the cells a
 * drive visits.
 *
 * Followed where the tree fits again (`treeFollow.ts`): each placement parked, taken back or moved
 * is weighed once, in constant time while its seat stands — no group scanned, no trade —, a
 * growth's members first weighed together as the build's are (`adopt`), and the
 * slots a trade swapped have their order words sent and both groups fitted before the next cut and
 * the next ray read the tree. `seating` counts the trades, and `takeTraded` names the placements
 * they moved: what a reader keeping the groups of placements moves them by
 * (`../../../placement/compose/gpuComposeSlot.ts`).
 */
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { appendTo } from '../../../../../math/src/sequence/counts.ts'
import { createMarkedList } from '../../../../../math/src/sequence/markedList.ts'
import { TREE_SPAN, type PlacementTree } from '../placement/placementTree.ts'
import { groupLevel } from '../placement/placementTreePack.ts'
import { partitionRow, seatKey, type Ordered } from '../placement/placementOrder.ts'
import { placementCell } from '../../partition/rowCells.ts'
import type { PackedDag } from '../types.ts'

/** What the seats read of the packing, live: its placements' rows and whether each root is parked. */
type SeatSource = Pick<PackedDag, 'worldSources' | 'rootNodes'>

/** Where a trade is written: the member slots whose order word changed, and the groups to fit again. */
export type SeatOut = { slots: { mark(slot: number): void }; groups: { add(g: number): void } }

/** A group no key owns. Keys are never negative (`seatKey`). */
const NONE = -1

/** A placement's state as last weighed: not yet, a member that pins its group whatever it does (no
 *  partition's row), a partition's row parked, one drawn. */
const UNSEEN = 0,
  FIXED = 1,
  PARKED = 2,
  DRAWN = 3

/** The groups of a key that owns none. */
const NO_GROUPS: readonly number[] = []

/** The seats of `packed`'s partition rows in `tree`, every member weighed once now. Its state is
 *  fields, each step a method of its own. */
export class TreeSeats {
  private readonly packed: SeatSource
  private readonly tree: PlacementTree
  /** Per group: the key that owns it, its rows of that key, the members that pin it, whether it is
   *  listed free. */
  private readonly owner: Float64Array
  private readonly mine: Uint32Array
  private readonly pinned: Uint32Array
  private readonly listed: Uint8Array
  /** Per placement: its state as last weighed, whether it counts in its group's rows of the owner. */
  private readonly state: Uint8Array
  private readonly owned: Uint8Array
  private readonly owns = new Map<number, number[]>()
  private readonly free: number[] = []
  private readonly waiting = createMarkedList()
  private readonly traded = createMarkedList()
  // Since the last retry: the keys a row left a group of, the groups that lost their owner.
  private readonly left = new Set<number>()
  private readonly ownerless = new Set<number>()
  private trades = 0
  /** The members weighed together so far (`adopt`). */
  private adopted = 0
  /** The drawn rows of a key the build left among other rows, until handed (`unseated`). */
  private handed: number[] = []

  constructor(packed: SeatSource, tree: PlacementTree) {
    this.packed = packed
    this.tree = tree
    const groups = groupLevel(tree).count
    this.owner = new Float64Array(groups).fill(NONE)
    this.mine = new Uint32Array(groups)
    this.pinned = new Uint32Array(groups)
    this.listed = new Uint8Array(groups)
    this.state = new Uint8Array(tree.slot.length)
    this.owned = new Uint8Array(tree.slot.length)
    // Every member weighed: the groups the build gave one key wholly are that key's; the drawn rows
    // of a key it left among other rows handed to the follower once (`unseated`).
    this.adopt(0, tree.count, this.handed)
  }

  private roots() {
    return this.packed.worldSources as readonly Ordered[]
  }

  private groupOf(w: number) {
    return Math.floor(this.tree.slot[w] / TREE_SPAN)
  }

  /** Group `g` listed free once, when no key owns it and nothing pins it. */
  private release(g: number) {
    if (this.owner[g] !== NONE || this.pinned[g] || this.listed[g]) return
    this.listed[g] = 1
    this.free.push(g)
  }

  /** Whether parked row `p` may be traded to another group: one no cell holds, or one whose key
   *  seats it again once drawn. Never a copy of a model's one cell (`filedCell`): it keeps its
   *  place parked and comes back drawn with no key, so it would stay where a trade sent it,
   *  pinning that group and widening its box. */
  private tradable(p: number) {
    const roots = this.roots()
    return !placementCell(roots[p]?.placement) || seatKey(roots, p) !== undefined
  }

  /** The first slot of group `g` a tradable parked row of a partition holds, -1 for none: parked
   *  as last weighed and still, never one taken back since and not followed yet — traded now, it
   *  would trade back once followed. */
  private spare(g: number) {
    const { tree, state } = this
    for (let s = g * TREE_SPAN, last = Math.min(tree.count, s + TREE_SPAN); s < last; s++) {
      const p = tree.order[s]
      if (
        p !== NO_INDEX &&
        state[p] === PARKED &&
        this.packed.rootNodes[p] === NO_INDEX &&
        this.tradable(p)
      )
        return s
    }
    return -1
  }

  /** A free group, none when no group is: one listed that is still free and holds a parked row. */
  private takeFree() {
    while (this.free.length) {
      const g = this.free.pop()!
      this.listed[g] = 0
      if (this.owner[g] === NONE && !this.pinned[g] && this.spare(g) >= 0) return g
    }
    return -1
  }

  /** Group `g` is `key`'s. */
  private claim(key: number, g: number) {
    this.owner[g] = key
    appendTo(this.owns, key, g)
  }

  /** Placement `w` counts in its group's rows of the owner. */
  private own(w: number, g: number) {
    this.owned[w] = 1
    this.mine[g]++
  }

  /** Placement `w` counts no more in its group's rows of the owner: the group whose last it was is
   *  no one's. */
  private disown(w: number) {
    const g = this.groupOf(w),
      key = this.owner[g]
    this.owned[w] = 0
    this.left.add(key)
    if (--this.mine[g]) return
    const held = this.owns.get(key)!
    held.splice(held.indexOf(g), 1)
    if (!held.length) this.owns.delete(key)
    this.owner[g] = NONE
    this.ownerless.add(g)
  }

  /** Placement `w` takes slot `to`, the parked row there takes `w`'s. */
  private trade(w: number, to: number, out: SeatOut) {
    const { tree } = this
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
    this.traded.add(w)
    this.traded.add(p)
    this.trades++
  }

  /** Drawn row `w`, of key `key` and counted in no group, seated in a group of its key (see the module). */
  private seat(w: number, key: number, out: SeatOut) {
    const g = this.groupOf(w)
    if (this.owner[g] === key) return this.own(w, g)
    // The group its key claimed last first: the one it fills, so a key's groups are read once a
    // group they fill, not once a row.
    const held = this.owns.get(key) ?? NO_GROUPS
    let to = -1,
      h = -1
    for (let at = held.length - 1; at >= 0 && to < 0; at--) {
      to = this.spare(held[at])
      h = held[at]
    }
    // Nothing but `w` pins its group: it is its key's where it stands, no trade.
    if (to < 0 && this.owner[g] === NONE && this.pinned[g] === 1) {
      this.claim(key, g)
      return this.own(w, g)
    }
    if (to < 0) {
      h = this.takeFree()
      if (h < 0) {
        this.waiting.add(w)
        return
      }
      this.claim(key, h)
      to = this.spare(h)
    }
    this.trade(w, to, out)
    this.pinned[g]--
    this.pinned[h]++
    this.own(w, h)
    this.release(g)
  }

  /** Placement `w`'s state and its group's pins as it is now: whether it is a partition's row
   *  drawn. */
  private weigh(w: number) {
    const { state, pinned } = this
    const g = this.groupOf(w)
    if (state[w] === UNSEEN) {
      state[w] = partitionRow(this.roots(), w) ? PARKED : FIXED
      if (state[w] === FIXED) pinned[g]++
    }
    if (state[w] === FIXED) return false
    const drawn = this.packed.rootNodes[w] !== NO_INDEX
    if (drawn !== (state[w] === DRAWN)) {
      pinned[g] += drawn ? 1 : -1
      state[w] = drawn ? DRAWN : PARKED
    }
    return drawn
  }

  /** The members of slots `from` to `to` weighed together, before any is seated: a group they
   *  give one key wholly is that key's, its drawn rows counted in it; the drawn rows of a key left
   *  among other rows listed in `left`. The build's members (`placementOrder`) and a growth's,
   *  appended in new groups of their own (`joinPlacementTree`): weighed one by one as followed, a
   *  growth's first row would make its group its key's where it stands while the members after it,
   *  a loaded model's among them, pinned it unseen. */
  private adopt(from: number, to: number, left?: number[]) {
    const first = Math.floor(from / TREE_SPAN),
      span = ceilDiv(to, TREE_SPAN) - first
    this.claimWhole(first, this.keysOf(from, to, first, span))
    this.countSeated(from, to, left)
    for (let at = 0; at < span; at++) this.release(first + at)
    this.adopted = to
  }

  /** Every member of slots `from` to `to` weighed, and per group of the `span` from `first`: the
   *  one key of its drawn rows (NaN for several, NONE for none) and how many they are. */
  private keysOf(from: number, to: number, first: number, span: number) {
    const counted = new Float64Array(span).fill(NONE),
      rows = new Uint32Array(span)
    for (let k = from; k < to; k++) {
      const w = this.tree.order[k]
      if (w === NO_INDEX) continue
      const at = Math.floor(k / TREE_SPAN) - first,
        key = this.weigh(w) ? seatKey(this.roots(), w) : undefined
      if (key === undefined) continue
      if (rows[at] && counted[at] !== key) counted[at] = Number.NaN
      else counted[at] = key
      rows[at]++
    }
    return { counted, rows }
  }

  /** The groups from `first` whose drawn rows are one key's and all that pins them, that key's. */
  private claimWhole(
    first: number,
    { counted, rows }: { counted: Float64Array; rows: Uint32Array },
  ) {
    for (let at = 0; at < rows.length; at++) {
      const g = first + at
      if (
        rows[at] &&
        rows[at] === this.pinned[g] &&
        this.owner[g] === NONE &&
        !Number.isNaN(counted[at])
      )
        this.claim(counted[at], g)
    }
  }

  /** The drawn rows of slots `from` to `to` counted in their group where a key owns it; those of a
   *  key standing in a group no one owns listed in `left`. */
  private countSeated(from: number, to: number, left?: number[]) {
    for (let k = from; k < to; k++) {
      const w = this.tree.order[k]
      if (w === NO_INDEX || this.state[w] !== DRAWN || this.owned[w]) continue
      if (this.owner[this.groupOf(w)] !== NONE) this.own(w, this.groupOf(w))
      else if (left && seatKey(this.roots(), w) !== undefined) left.push(w)
    }
  }

  /** Placement `w`, parked, taken back or moved, weighed as it is now (`weigh`), and a drawn row of
   *  a key seated in a group of that key (`seat`); a trade written to `out`. Constant time while
   *  that holds; a growth's members appended since the last are adopted first, together (`adopt`). */
  follow(w: number, out: SeatOut) {
    const { tree } = this
    if (tree.count !== this.adopted) this.adopt(this.adopted, tree.count)
    if (w >= tree.slot.length || tree.slot[w] === NO_INDEX) return
    const drawn = this.weigh(w)
    if (this.state[w] === FIXED) return
    const g = this.groupOf(w),
      key = drawn ? seatKey(this.roots(), w) : undefined
    if (this.owned[w] && this.owner[g] !== key) this.disown(w)
    if (key !== undefined && !this.owned[w]) this.seat(w, key, out)
    this.release(this.groupOf(w))
  }

  /** The rows that found no group free weighed again where one may seat them now: every one once
   *  a group is free; else those of a key a row left a group of, and those standing in a group
   *  that lost its owner. */
  retry(out: SeatOut) {
    const { waiting, left, ownerless } = this
    // A group free as the retry starts: every row weighed, those after the first that takes it
    // included — its key's group then, it seats them.
    const anyFree = this.free.length > 0
    const room = waiting.count > 0 && (anyFree || left.size > 0 || ownerless.size > 0)
    // Listed anew by `seat` while they find no group free, or kept as they wait.
    const again = room ? waiting.list.slice(0, waiting.count) : []
    if (room) waiting.clear()
    for (const w of again) {
      const key = seatKey(this.roots(), w)
      if (anyFree || key === undefined || left.has(key) || ownerless.has(this.groupOf(w)))
        this.follow(w, out)
      else waiting.add(w)
    }
    left.clear()
    ownerless.clear()
  }

  /** The drawn rows of a key the build left among other rows, handed once: the follower weighs
   *  them at its first fit, which seats them. */
  unseated() {
    const handed = this.handed
    this.handed = []
    return handed
  }

  /** How many trades the seats made. */
  get seating() {
    return this.trades
  }

  /** The placements a trade moved since last taken, each once, handed to `visit`: what a reader
   *  keeping the groups of placements moves, and no other. */
  takeTraded(visit: (w: number) => void) {
    const { traded } = this
    for (let i = 0; i < traded.count; i++) visit(traded.list[i])
    traded.clear()
  }
}

/** The seats of `packed`'s partition rows in `tree`, every member weighed once now. */
export const createTreeSeats = (packed: SeatSource, tree: PlacementTree) =>
  new TreeSeats(packed, tree)
