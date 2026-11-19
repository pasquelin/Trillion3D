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

/** The seats of `packed`'s partition rows in `tree`, every member weighed once now. */
export function createTreeSeats(packed: SeatSource, tree: PlacementTree) {
  const groups = groupLevel(tree).count
  const owner = new Float64Array(groups).fill(NONE),
    mine = new Uint32Array(groups),
    pinned = new Uint32Array(groups),
    listed = new Uint8Array(groups)
  const state = new Uint8Array(tree.slot.length),
    owned = new Uint8Array(tree.slot.length)
  const owns = new Map<number, number[]>(),
    free: number[] = [],
    waiting = createMarkedList(),
    traded = createMarkedList()
  // Since the last retry: the keys a row left a group of, the groups that lost their owner.
  const left = new Set<number>(),
    ownerless = new Set<number>()
  let seating = 0
  const roots = () => packed.worldSources as readonly Ordered[]
  const groupOf = (w: number) => Math.floor(tree.slot[w] / TREE_SPAN)

  /** Group `g` listed free once, when no key owns it and nothing pins it. */
  function release(g: number) {
    if (owner[g] !== NONE || pinned[g] || listed[g]) return
    listed[g] = 1
    free.push(g)
  }

  /** Whether parked row `p` may be traded to another group: one no cell holds, or one whose key
   *  seats it again once drawn. Never a copy of a model's one cell (`filedCell`): it keeps its
   *  place parked and comes back drawn with no key, so it would stay where a trade sent it,
   *  pinning that group and widening its box. */
  const tradable = (p: number) =>
    !placementCell(roots()[p]?.placement) || seatKey(roots(), p) !== undefined

  /** The first slot of group `g` a tradable parked row of a partition holds, -1 for none: parked
   *  as last weighed and still, never one taken back since and not followed yet — traded now, it
   *  would trade back once followed. */
  function spare(g: number) {
    for (let s = g * TREE_SPAN, last = Math.min(tree.count, s + TREE_SPAN); s < last; s++) {
      const p = tree.order[s]
      if (p !== NO_INDEX && state[p] === PARKED && packed.rootNodes[p] === NO_INDEX && tradable(p))
        return s
    }
    return -1
  }

  /** A free group, none when no group is: one listed that is still free and holds a parked row. */
  function takeFree() {
    while (free.length) {
      const g = free.pop()!
      listed[g] = 0
      if (owner[g] === NONE && !pinned[g] && spare(g) >= 0) return g
    }
    return -1
  }

  /** Group `g` is `key`'s. */
  function claim(key: number, g: number) {
    owner[g] = key
    appendTo(owns, key, g)
  }

  /** Placement `w` counts in its group's rows of the owner. */
  function own(w: number, g: number) {
    owned[w] = 1
    mine[g]++
  }

  /** Placement `w` counts no more in its group's rows of the owner: the group whose last it was is
   *  no one's. */
  function disown(w: number) {
    const g = groupOf(w)
    owned[w] = 0
    left.add(owner[g])
    if (--mine[g]) return
    const held = owns.get(owner[g])!
    held.splice(held.indexOf(g), 1)
    if (!held.length) owns.delete(owner[g])
    owner[g] = NONE
    ownerless.add(g)
  }

  /** Placement `w` takes slot `to`, the parked row there takes `w`'s. */
  function trade(w: number, to: number, out: SeatOut) {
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
    traded.add(w)
    traded.add(p)
    seating++
  }

  /** Drawn row `w`, of key `key` and counted in no group, seated in a group of its key (see the module). */
  function seat(w: number, key: number, out: SeatOut) {
    const g = groupOf(w)
    if (owner[g] === key) return own(w, g)
    // The group its key claimed last first: the one it fills, so a key's groups are read once a
    // group they fill, not once a row.
    const held = owns.get(key) ?? NO_GROUPS
    let to = -1,
      h = -1
    for (let at = held.length - 1; at >= 0 && to < 0; at--) {
      to = spare(held[at])
      h = held[at]
    }
    // Nothing but `w` pins its group: it is its key's where it stands, no trade.
    if (to < 0 && owner[g] === NONE && pinned[g] === 1) {
      claim(key, g)
      return own(w, g)
    }
    if (to < 0) {
      h = takeFree()
      if (h < 0) {
        waiting.add(w)
        return
      }
      claim(key, h)
      to = spare(h)
    }
    trade(w, to, out)
    pinned[g]--
    pinned[h]++
    own(w, h)
    release(g)
  }

  /** Placement `w`'s state and its group's pins as it is now: whether it is a partition's row
   *  drawn. */
  function weigh(w: number) {
    const g = groupOf(w)
    if (state[w] === UNSEEN) {
      state[w] = partitionRow(roots(), w) ? PARKED : FIXED
      if (state[w] === FIXED) pinned[g]++
    }
    if (state[w] === FIXED) return false
    const drawn = packed.rootNodes[w] !== NO_INDEX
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
  function adopt(from: number, to: number, left?: number[]) {
    const first = Math.floor(from / TREE_SPAN),
      span = ceilDiv(to, TREE_SPAN) - first
    const counted = new Float64Array(span).fill(NONE),
      rows = new Uint32Array(span)
    for (let k = from; k < to; k++) {
      const w = tree.order[k]
      if (w === NO_INDEX) continue
      const at = Math.floor(k / TREE_SPAN) - first,
        key = weigh(w) ? seatKey(roots(), w) : undefined
      if (key === undefined) continue
      if (rows[at] && counted[at] !== key) counted[at] = Number.NaN
      else counted[at] = key
      rows[at]++
    }
    for (let at = 0; at < span; at++) {
      const g = first + at
      if (rows[at] && rows[at] === pinned[g] && owner[g] === NONE && !Number.isNaN(counted[at]))
        claim(counted[at], g)
    }
    for (let k = from; k < to; k++) {
      const w = tree.order[k]
      if (w === NO_INDEX || state[w] !== DRAWN || owned[w]) continue
      if (owner[groupOf(w)] !== NONE) own(w, groupOf(w))
      else if (left && seatKey(roots(), w) !== undefined) left.push(w)
    }
    for (let at = 0; at < span; at++) release(first + at)
    adopted = to
  }

  /** Placement `w` weighed as it is now (`weigh`), and a drawn row of a key seated in a group of
   *  that key (`seat`). Constant time while that holds; a growth's members appended since the last
   *  are adopted first, together (`adopt`). */
  function follow(w: number, out: SeatOut) {
    if (tree.count !== adopted) adopt(adopted, tree.count)
    if (w >= tree.slot.length || tree.slot[w] === NO_INDEX) return
    const drawn = weigh(w)
    if (state[w] === FIXED) return
    const g = groupOf(w),
      key = drawn ? seatKey(roots(), w) : undefined
    if (owned[w] && owner[g] !== key) disown(w)
    if (key !== undefined && !owned[w]) seat(w, key, out)
    release(groupOf(w))
  }

  // Every member weighed: the groups the build gave one key wholly are that key's; the drawn rows
  // of a key it left among other rows handed to the follower once (`unseated`).
  let adopted = 0,
    unseated: number[] = []
  adopt(0, tree.count, unseated)

  return {
    /** Placement `w`, parked, taken back or moved, weighed as it is now; a trade written to `out`. */
    follow,
    /** The rows that found no group free weighed again where one may seat them now: every one once
     *  a group is free; else those of a key a row left a group of, and those standing in a group
     *  that lost its owner. */
    retry(out: SeatOut) {
      // A group free as the retry starts: every row weighed, those after the first that takes it
      // included — its key's group then, it seats them.
      const anyFree = free.length > 0
      const room = waiting.count > 0 && (anyFree || left.size > 0 || ownerless.size > 0)
      // Listed anew by `seat` while they find no group free, or kept as they wait.
      const again = room ? waiting.list.slice(0, waiting.count) : []
      if (room) waiting.clear()
      for (const w of again) {
        const key = seatKey(roots(), w)
        if (anyFree || key === undefined || left.has(key) || ownerless.has(groupOf(w)))
          follow(w, out)
        else waiting.add(w)
      }
      left.clear()
      ownerless.clear()
    },
    /** The drawn rows of a key the build left among other rows, handed once: the follower weighs
     *  them at its first fit, which seats them. */
    unseated() {
      const left = unseated
      unseated = []
      return left
    },
    /** How many trades the seats made. */
    get seating() {
      return seating
    },
    /** The placements a trade moved since last taken, each once, handed to `visit`: what a reader
     *  keeping the groups of placements moves, and no other. */
    takeTraded(visit: (w: number) => void) {
      for (let i = 0; i < traded.count; i++) visit(traded.list[i])
      traded.clear()
    },
  }
}

export type TreeSeats = ReturnType<typeof createTreeSeats>
