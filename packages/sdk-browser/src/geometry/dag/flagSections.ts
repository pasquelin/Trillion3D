import { listedPages } from './pack/packSlots.ts'
import { cutListCaps, type CutListCaps } from './lists/cutListCaps.ts'
import type { PackedDag } from './types.ts'
import { laidTree } from './placement/placementTree.ts'
import { clamp, clampLowWins } from '../../../../math/src/scalar/reals.ts'

/**
 * THE CUT'S FLAGS, LAID OUT ONCE FOR ITS LISTS' CAPS (`lists/cutListCaps.ts`): its descent array,
 * its candidate clusters and the post pass's held items, each section sized at its cap within
 * what the packing can ever hold, never grown on demand. A cut that passes a cap draws what fits and
 * says so (`lists/listFeedback.ts`); caps changed at run time lay the flags out again between two
 * frames (`queueGrowth.ts`). The clusters the cut draws are not among them: they lie in the list of
 * visible clusters (`visible/layout.ts`), whose room follows what the cut asks of it
 * (`visible/visibleGrowth.ts`).
 */

/** The entries queue 0 holds as a cut starts, one `dagPrepare` thread each: without a placement
 *  tree, every placement's root; with one, the tree's top nodes, then each member drawn whatever
 *  the view (`shader/placementTreeWgsl.ts`). */
function queueZeroEntries(packed: Partial<Pick<PackedDag, 'worldCount' | 'placementTree'>>) {
  const tree = packed.placementTree
  if (!tree) return Math.max(1, packed.worldCount ?? 0)
  return tree.levels[0].count + tree.always.set.count
}

/** The placements a cut opens now: those its roots fill (`PackedDag.live`), the room past them
 *  none — what its kernels read as `cutView.worldCount` (`uniforms.ts`). */
export const livePlacements = (packed: Pick<PackedDag, 'worldCount' | 'live'>) =>
  packed.live?.worlds ?? packed.worldCount

/** The entries queue 0 holds as a cut starts now (`queueZeroEntries`), one root a placement its
 *  roots fill without a tree (`livePlacements`): the room past them seeds no thread, while its
 *  tables stay laid out for it. */
export function liveQueueZeroEntries(
  packed: Partial<Pick<PackedDag, 'worldCount' | 'live' | 'placementTree'>>,
) {
  const { live, placementTree } = packed
  return live && !placementTree ? Math.max(1, live.worlds) : queueZeroEntries(packed)
}

/** The entries a pass's descent array holds that no node budget bounds: queue 0's
 *  (`queueZeroEntries`), and with a placement tree each of its cells and each member a kept group
 *  deposits, once a pass at most (`shader/placementTreeWgsl.ts`). A tree asleep in the room
 *  (`PackedDag.roomTree`) is counted woken, queue 0 laid out for its top and for every placement,
 *  each of which it seeds while the tree sleeps. */
export function instanceEntries(
  packed: Partial<Pick<PackedDag, 'worldCount' | 'placementTree' | 'roomTree'>>,
) {
  const tree = laidTree(packed)
  if (!tree) return queueZeroEntries(packed)
  const zero = packed.placementTree
    ? queueZeroEntries(packed)
    : tree.levels[0].count + Math.max(1, packed.worldCount ?? 0)
  let cells = 0
  for (let l = 0; l < tree.levels.length; l++) cells += tree.levels[l].count
  return zero + cells + tree.capacity
}

/**
 * What a cut's `flags` is laid out for, and the budget its kernels hold one pass's nodes to: the
 * words of the descent array, two an entry, as many entries as the post pass's held items, three
 * words each; the candidate clusters' entries — the descent's, both passes', and from the list's
 * end those the previous image's pyramid hid, the one budget all of them share —; and the nodes one
 * pass opens (`shader/levelWgsl.ts`).
 */
export type FlagShape = { queueWords: number; candCap: number; nodeBudget: number }

/** Words of a candidate entry — the page, its placement —, the descent's or one the previous
 *  pyramid hid, `candCap` of them. */
export const CAND_WORDS = 2
/** Words of an item the previous pyramid hid (`postNode`): the first item, its placement, and the
 *  mask of the items held from it — a node's children, as their parent holds them. */
export const POST_WORDS = 3

/** A section of the flags: its words in a flags of a shape, and the same count as the kernel spells
 *  it on the cut's uniform block, where a section follows it to start behind it. */
type FlagSection = { words: (shape: FlagShape) => number; wgsl?: string }

/** The sections of the flags in order — the descent array, `queueWords`; the candidates, `candCap`
 *  entries; as many held items, `POST_WORDS` each, as the descent array holds entries —: the one
 *  table the host reads (`flagSectionStart`, `flagShapeWords`) and the kernel's list bases are
 *  written from (`flagSectionStartExpression`). */
const FLAG_SECTIONS: readonly FlagSection[] = [
  { words: ({ queueWords }) => queueWords, wgsl: 'cutView.queueCap' },
  { words: ({ candCap }) => CAND_WORDS * candCap, wgsl: `${CAND_WORDS}u*cutView.candCap` },
  { words: ({ queueWords }) => (queueWords / 2) * POST_WORDS },
]

/** First word of section `s` of a `flags` of `shape`: the kernel's list bases — the descent array,
 *  the candidates, then the post pass's held items (`candBase`, `postNodeBase`). */
export function flagSectionStart(s: number, shape: FlagShape) {
  let start = 0
  for (let k = 0, end = Math.min(s, FLAG_SECTIONS.length); k < end; k++)
    start += FLAG_SECTIONS[k].words(shape)
  return start
}

/** The first word of section `s` as the kernel computes it: the words of the sections before it. */
export const flagSectionStartExpression = (s: number) =>
  FLAG_SECTIONS.slice(0, s)
    .flatMap(({ wgsl }) => wgsl ?? [])
    .join('+')

/** The words of the sections of a `flags` of `shape`. */
export const flagShapeWords = (shape: FlagShape) => flagSectionStart(FLAG_SECTIONS.length, shape)

/**
 * The shape of `packed`'s flags for the lists' `caps`, each section at its cap within what the
 * packing can ever hold — a pure saving, no cut asks past it: a pass opens each placement's node
 * once at most (`PackedDag.entryCount`), the descent array holding them beside the entries no
 * budget bounds (`instanceEntries`); a cut lists each page once a pass and holds back for the post
 * pass only pages it listed, so its candidates never pass twice the pages it lists at most, `more`
 * slots taken (`listedPages`). The flags are a record
 * table (`cut/cutTables.ts`): no section is held to a binding.
 */
export function dagFlagShape(
  packed: Pick<PackedDag, 'pageCount'> &
    Partial<
      Pick<
        PackedDag,
        'entryCount' | 'nodeCount' | 'worldCount' | 'placementTree' | 'roomTree' | 'slots'
      >
    >,
  caps: CutListCaps = cutListCaps(),
  more = 0,
): FlagShape {
  const pages = Math.max(1, listedPages(packed, more)),
    nodeBudget = clamp(packed.entryCount ?? packed.nodeCount ?? 0, 1, caps.nodes)
  return {
    queueWords: 2 * (nodeBudget + instanceEntries(packed)),
    candCap: clampLowWins(2 * pages, 1, caps.candidates),
    nodeBudget,
  }
}

/** The nodes a descent over views has room for at once, up to what they can open (`viewsNodeBudget`). */
export const VIEWS_NODE_ROOM = 65536

/**
 * The nodes a descent over views may open: what they can open at most, `asked`, each opening its
 * nodes once, within the room and `cap`; `least` at least. A budget of one view's drops the last
 * nodes walked, and the clusters under them from every view: what a small hierarchy asks, opening
 * whole in each. A large one opens what the pages on the screen hold, whatever its size (of 20 views
 * together, 8679 nodes of 10485 for a mesh of a million triangles filling the view, 8062 of 42027 on
 * Bistro), where `asked` would hold flags of up to 60 MB unread. A crowd of small ones asks about its
 * nodes: past the room, the peak the descent reads back raises `least`.
 */
export const viewsNodeBudget = (asked: number, least: number, cap: number) =>
  Math.max(1, least, Math.min(asked, VIEWS_NODE_ROOM, cap))

/** Whether two shapes lay the flags out alike and hold the same budget. */
export const sameFlagShape = (a: FlagShape, b: FlagShape) =>
  a.queueWords === b.queueWords && a.candCap === b.candCap && a.nodeBudget === b.nodeBudget
