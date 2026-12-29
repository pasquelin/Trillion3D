import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createCutReadiness, type CutReadiness } from '../cut/readiness.ts'
import type { ResidencyChanges } from '../../gpu/core/selection.ts'
import type { CullingLinks } from '../cut/links.ts'
import type { DagCutLinks, PackedDag } from './types.ts'
import { createChangedRuns, type ChangedRuns } from '../residency/ranges.ts'
import { uniqueSortedInPlace } from '../../../../math/src/scalar/integers.ts'
import { lastAtMost } from '../../../../math/src/scalar/search.ts'
import { memberShift } from './placement/placementTree.ts'
import { deepestLevel } from './hierarchy.ts'
import { infoAt, rootOfPacked } from '../selection/placements.ts'
import { NO_PAGES, slotInfoBase, slotOfShare, slotShare } from './pack/packSlots.ts'
import type { PageResidency } from '../../gpu/core/selection.ts'

/** The resident pages of every share by the level their descent must reach, counted in `levels`
 *  as pages join and leave: the levels the cut dispatches are one past the deepest
 *  (`packed.residentLevels`, `encode.ts`). A page under the tree stands `shift` levels lower
 *  (`packPlan`). */
function residentLevelsOf(packed: PackedDag) {
  const levels = new Uint32Array(Math.max(1, packed.levelSizes.length))
  packed.residentLevels = () => Math.max(1, deepestLevel(levels))
  return { levels, shift: memberShift(packed.placementTree) }
}

/**
 * The cut rule's residency over a whole packing: one `createCutReadiness` per SHARE — a page array
 * on a node array (`PackedDag.shares`) —, read at its cluster records (`PackedDag.infoShift`).
 * Every placement of a share reads the pages its records name — the same slots of the pool,
 * resident or not together —, so their residency and the rule's readiness are the share's: an
 * instanced batch of a million placements holds one state, as one placement would. The kernel's
 * host feeds it the per-page residency and uploads what changed (`residencyUpload.ts`), whose bit
 * sets — a bit a cluster record — are then the only dense copy of it: a leaf drops on its floor
 * only once every cluster of it reads its finer group resident there (`shader/floorWgsl.ts`).
 *
 * The state itself is held for the shares with a resident page only (`../cut/readiness.ts`, #483
 * rule 6).
 */
export function createDagReadiness(packed: PackedDag) {
  const { levels, shift } = residentLevelsOf(packed)
  const r: Readiness = {
    packed,
    ...{ blank: new Map(), blankPages: new Map(), states: [], bases: [], held: [] },
    dirty: createChangedRuns(),
    ...{ heldCount: 0, pages: [], s: 0, last: 0, hostBytes: 0 },
    levels,
    shift,
    onPage: (rank: number) => r.pages.push(r.bases[r.s] + rank),
  }
  // Nothing is resident yet: each share reads its primitive's state with nothing resident.
  appendShares(r)
  return joined({
    /** The ranks of share `s`'s pages that are ready with nothing resident, and those whose
     *  children are: the same for every share of a primitive, found once per shared state. */
    blankPages: (s: number) => blankPagesOf(r, s),
    /** The shares known; the first cluster record of share `s` — its pages' bits follow —, and
     *  its links, its first placement's. */
    get shareCount() {
      return r.states.length
    },
    shareBase: (s: number) => r.bases[s],
    shareLinks: (s: number) => linksOf(packed, s),
    /** The rule's `resident(c)` and `resident(childGroup(c))` of cluster record `n`; a record no
     *  share holds — room a growth has not filled — is neither. */
    isReady: (n: number) => readyAt(r, n, false),
    isChildReady: (n: number) => readyAt(r, n, true),
    /** The shares a growth appended (`appendDagRoots`), up to `packed.shares`' end, each read with
     *  nothing resident; the first of them. The pages counted stand below the tree the room woke
     *  with them, if it did (`pack/packWake.ts`). */
    append() {
      const from = appendShares(r)
      followTree(r)
      return from
    },
    /** Whether share `s` holds a state of its own: one of its pages is resident, or given up. */
    holds: (s: number) => r.held[s],
    /** Share `s`, a slot that holds no page resident, is the actor's that took it from now on, read
     *  with nothing resident (`runtime/runtimeSeats.ts`). */
    reseat: (s: number) => void (r.states[s] = blankOf(r, linksOf(packed, s))),
    /** The shares holding a state of their own: those a page of which is resident. */
    get heldShares() {
      return r.heldCount
    },
    /** Bytes of the host tables: each share's state, sized by its resident pages. Read in constant
     *  time, whatever the number of placements (#483 rule 7). */
    get hostBytes() {
      return r.hostBytes
    },
    /** Reads `resident` at the packed pages `changes` names — every share's pages when there is
     *  none —, and settles: what is handed over is what moved from the state with nothing
     *  resident, as cluster records. */
    apply: (resident: PageResidency, changes?: ResidencyChanges) => apply(r, resident, changes),
  })
}

type Readiness = {
  packed: PackedDag
  /** A share holds its own state only while one of its pages is resident: otherwise it reads its
   *  primitive's state with nothing resident, one shared by every share of the primitive — its
   *  hierarchy's links, which fix its page count, and its structure. The heap thus follows what is
   *  resident, never the placement count (#1235, #483 rule 6). */
  blank: Map<CullingLinks, Map<DagCutLinks['structure'], CutReadiness>>
  /** Per share: its state, its first cluster record, and whether the state is its own. */
  states: CutReadiness[]
  bases: number[]
  held: boolean[]
  blankPages: Map<CutReadiness, { ready: number[]; child: number[] }>
  /** The resident pages at each level their descent must reach (`levels` of
   *  `createDagReadiness`), and the tree levels above every placement's. */
  levels: Uint32Array
  shift: number
  heldCount: number
  /** Shares `set` touched since the last settle. */
  dirty: ChangedRuns
  pages: number[]
  /** The share being settled, which `onPage` reads, and the one `shareOf` found last: a walk over
   *  records in order finds the next there or just behind, without a search. */
  s: number
  last: number
  /** Every share's `hostBytes`, kept as a running total: each settle adds what moved. */
  hostBytes: number
  onPage: (rank: number) => void
}

/** Share `s`'s links: its first placement's, which every placement of it shares; those of no page
 *  for a slot no actor holds (`PackedDag.slots`). */
const linksOf = (packed: PackedDag, s: number) => packed.cutLinks[packed.shares[s]] ?? NO_PAGES

/** Whether share `s` holds cluster record `n`. */
const holds = (r: Readiness, s: number, n: number) =>
  n >= r.bases[s] && n - r.bases[s] < linksOf(r.packed, s).pageCount

/** The first cluster record of share `s`: its first placement's, or its slot's (`PackedDag.slots`),
 *  whether an actor sits in it or not. */
export function shareInfoBase(packed: PackedDag, s: number) {
  const at = slotOfShare(packed.slots, s),
    w = packed.shares[s]
  return at < 0
    ? infoAt(packed.infoShift, w, packed.cutLinks[w].pageBase)
    : slotInfoBase(packed.slots!, at)
}

/** The share cluster record `n` lies in, `bases` the first record of each: past an actor's first
 *  slot, the share of that one. */
export function shareAt({ slots }: PackedDag, bases: readonly number[], n: number) {
  const s = lastAtMost(bases, n),
    at = slotOfShare(slots, s)
  return at < 0 ? s : slotShare(slots!, slots!.heads[at])
}

/** The share holding cluster record `n`, -1 past every share's records: the one found last, or the
 *  one after it, tried first. */
function shareOf(r: Readiness, n: number) {
  for (let s = r.last, k = 0; k < 2 && s < r.bases.length; k++, s++)
    if (holds(r, s, n)) return (r.last = s)
  const s = shareAt(r.packed, r.bases, n)
  return holds(r, s, n) ? (r.last = s) : -1
}

/** `isReady`, or `isChildReady` when `child`, of cluster record `n`. */
function readyAt(r: Readiness, n: number, child: boolean) {
  const s = shareOf(r, n)
  if (s < 0) return false
  const state = r.states[s]
  return child ? state.isChildReady(n - r.bases[s]) : state.isReady(n - r.bases[s])
}

/** The shares `packed.shares` lists past those known, read with nothing resident; the first of
 *  them. */
function appendShares(r: Readiness) {
  const { packed } = r,
    from = r.states.length
  for (let s = from; s < packed.shares.length; s++) {
    r.bases.push(shareInfoBase(packed, s))
    r.states.push(blankOf(r, linksOf(packed, s)))
    r.held.push(false)
  }
  return from
}

function blankOf(r: Readiness, { structure, links }: DagCutLinks) {
  let byStructure = r.blank.get(links)
  if (!byStructure) r.blank.set(links, (byStructure = new Map()))
  let shared = byStructure.get(structure)
  if (!shared) byStructure.set(structure, (shared = createCutReadiness(structure)))
  return shared
}

/** The ranks of share `s`'s blank state that read ready, and those whose children do. */
function blankPagesOf(r: Readiness, s: number) {
  const links = linksOf(r.packed, s),
    state = blankOf(r, links)
  let pages = r.blankPages.get(state)
  if (!pages) {
    const ready: number[] = [],
      child: number[] = []
    for (let page = 0; page < links.pageCount; page++) {
      if (state.isReady(page)) ready.push(page)
      if (state.isChildReady(page)) child.push(page)
    }
    r.blankPages.set(state, (pages = { ready, child }))
  }
  return pages
}

function own(r: Readiness, s: number, links: DagCutLinks) {
  if (!r.held[s]) {
    r.held[s] = true
    r.heldCount++
    r.states[s] = createCutReadiness(links.structure)
  }
  return r.states[s]
}

/** Settles every share `set` touched; returns the sorted, repeat-free cluster records whose
 *  readiness changed. */
function settle(r: Readiness) {
  const { states, pages } = r
  pages.length = 0
  for (const touched of r.dirty.take()) {
    const state = states[(r.s = touched)]
    r.hostBytes += state.settle(r.onPage)
    // Its last page left: it reads the shared state again, which holds the same values.
    if (state.holdsNothing()) {
      r.hostBytes -= state.hostBytes()
      states[touched] = blankOf(r, linksOf(r.packed, touched))
      r.held[touched] = false
      r.heldCount--
    }
  }
  uniqueSortedInPlace(pages)
  return { pages }
}

/** The resident pages counted `shift` levels lower once the packing's tree woke in its room: the
 *  levels its members' pages stand at, every count moved as the tree's levels set above them. */
function followTree(r: Readiness) {
  const shift = memberShift(r.packed.placementTree),
    by = shift - r.shift
  if (by <= 0) return
  r.levels.copyWithin(by, 0, r.levels.length - by)
  r.levels.fill(0, 0, by)
  r.shift = shift
}

/** Page `rank` of share `s` (`links`) resident or not, and given up for good or not, as its first
 *  placement's packed page reads it in `resident`: every placement of the share reads the same
 *  slots. A share holds a state of its own for a page given up as for a resident one. */
function set(r: Readiness, s: number, links: DagCutLinks, rank: number, resident: PageResidency) {
  const at = links.pageBase + rank,
    value = !!resident.flag(at),
    refused = !!resident.refused?.(at)
  if (!value && !refused && !r.held[s]) return
  const state = own(r, s, links)
  if (state.refuse(rank, refused)) r.dirty.mark(s)
  if (!state.set(rank, value)) return
  r.dirty.mark(s)
  // The page joins or leaves the levels the descent reaches.
  const level = Math.min((links.depth?.[rank] ?? 0) + r.shift, r.levels.length - 1)
  r.levels[level] += value ? 1 : -1
}

/** The changed packed pages read at their shares: a page of a placement past its share's first is
 *  that first one's, read once. */
function applyChanges(r: Readiness, resident: PageResidency, changes: ResidencyChanges) {
  const { packed } = r
  for (let i = 0; i < changes.count; i++) {
    const page = changes.pages[i],
      w = rootOfPacked(packed.pageIndex, page)
    const s = w < 0 ? -1 : shareOf(r, infoAt(packed.infoShift, w, page))
    if (s >= 0 && packed.shares[s] === w)
      set(r, s, packed.cutLinks[w], page - packed.cutLinks[w].pageBase, resident)
  }
}

function apply(r: Readiness, resident: PageResidency, changes: ResidencyChanges | undefined) {
  if (changes) applyChanges(r, resident, changes)
  else
    for (let s = 0; s < r.states.length; s++) {
      const links = linksOf(r.packed, s)
      for (let rank = 0; rank < links.pageCount; rank++) set(r, s, links, rank, resident)
    }
  return settle(r)
}
