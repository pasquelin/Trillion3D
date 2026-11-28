import { farFieldEdits } from '../../../../sdk-core/src/scene/core/nodeEdits.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { sameRange } from '../../../../math/src/matrix/matrixElements.ts'
import type { ClusterRoot } from '../../geometry/selection/types.ts'
import { pagesNode, rowSourceAt, rowSources } from '../../placement/hidden.ts'
import { rowFarFieldMoves, type PlacementRows } from '../../placement/rows/rows.ts'
import { catalogueLeaves } from '../prepare/catalogueGrowth.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The far-field objects of a runtime's cut as its filter holds them (`farFieldOf`). */
export type FarField = {
  /** The cut's filter bits (`../../geometry/selection/viewFilter.ts`): a bit a placement, set when
   *  the primed draw leaves it out — every placement whose node does not set `farField`. The
   *  array's identity is the set's revision; none while no placement is flagged. */
  bits: Uint32Array | undefined
  /** The placements whose node sets `farField`. */
  count: number
}

/** What a set was read under, each count moved by the one writer of what it reads: the roots held
 *  and the roots their ranks name (`ranksEpoch`, which a compaction of the ranks moves), the
 *  records the catalogue let go (`catalogueLeaves`: a page list's node), the rows' flags and
 *  sources moved (`rowFarFieldMoves`), the nodes' flags changed (`farFieldEdits`) — none of them a
 *  pose —; written in place at each read that walks the roots. And the words it is read into, held
 *  from read to read: a set read again is a new array only where it changed. */
type Read = {
  roots: number
  epoch: number
  left: number
  rows: number
  flags: number
  held: FarField
  words: Uint32Array
}

const reads = new WeakMap<object, Read>()

/** What `rt` read last, a read that matches no key before its first. */
function readOf(rt: WebgpuPagesRuntime) {
  let read = reads.get(rt)
  if (!read) {
    const held: FarField = { bits: undefined, count: 0 },
      words = new Uint32Array(1)
    reads.set(rt, (read = { roots: -1, epoch: 0, left: 0, rows: 0, flags: 0, held, words }))
  }
  return read
}

/**
 * THE PLACEMENTS OF THE PRIMED DRAW: those whose node sets `farField` (`Object3D.farField`), as the
 * filter bits the cut leaves the others out by — a placed row of a streamed cell by its own flag
 * (`PlacementRows.farField`). Read again only when what it reads moved, as its one writer says
 * (`Read`): the roots, a record let go, a row's flag or source, a node's flag — a pose moves none
 * of them —; a set that did not change is the array it was, so the cut in hand stands and the GPU
 * holds its bits already (`../../geometry/dag/viewFilterRegion.ts`): read again, a set that stands
 * allocates nothing, a set that changes makes one copy of its words and one record, and the held
 * words grow (`resized`) as the roots do.
 */
export function farFieldOf(rt: WebgpuPagesRuntime): FarField {
  const roots = rt.layout.selectionRoots,
    epoch = rt.layout.ranksEpoch,
    left = catalogueLeaves(),
    rows = rowFarFieldMoves(),
    flags = farFieldEdits()
  const read = readOf(rt)
  if (
    read.roots === roots.length &&
    read.epoch === epoch &&
    read.left === left &&
    read.rows === rows &&
    read.flags === flags
  )
    return read.held
  const size = Math.max(1, ceilDiv(roots.length, 32)),
    words = allSet(read.words, size, roots.length),
    count = readFarField(roots, words),
    before = read.held
  read.words = words
  if (before.count !== count || (count > 0 && !sameWords(before.bits, words, size)))
    read.held = { bits: count > 0 ? words.slice(0, size) : undefined, count }
  read.roots = roots.length
  read.epoch = epoch
  read.left = left
  read.rows = rows
  read.flags = flags
  return read.held
}

/** Whether `bits` holds the first `size` of `words`. */
const sameWords = (bits: Uint32Array | undefined, words: Uint32Array, size: number) =>
  !!bits && bits.length === size && sameRange(bits, words, size)

/** `words`, made `size` long at least, its first `size` a bit set for each of `length` roots. */
function allSet(held: Uint32Array, size: number, length: number) {
  const words = resized(held, size)
  words.fill(0xffffffff, 0, size)
  // Past the last root a bit names no placement: left clear.
  const used = length - 32 * (size - 1)
  if (used < 32) words[size - 1] = used > 0 ? (1 << used) - 1 : 0
  return words
}

/**
 * The far-field set of `roots` cleared from `words` (`FarField.bits`), and how many it holds: a
 * root is far-field when its node or its row (`PlacementRows.farField`) says so, its node read by
 * the parts `rootSource` (`../../placement/hidden.ts`) is written with, assembled in its order,
 * each at its grain. Consecutive roots on one table of rows read its sources (`rowSources`) and its
 * column once, on one page list its node (`pagesNode`) once, and on one source its flag once; each
 * root reads its own mesh in the sources held (`rowSourceAt`).
 */
function readFarField<T extends { drawSource?: { node?: Object3D } }>(
  roots: readonly ClusterRoot<T>[],
  words: Uint32Array,
) {
  let count = 0,
    rows: PlacementRows | null = null,
    sources: PlacementRows['sources'],
    column: Uint8Array | undefined,
    pages: readonly T[] | null = null,
    node: Object3D | undefined,
    source: Object3D | undefined,
    far = false
  for (let rank = 0; rank < roots.length; rank++) {
    const root = roots[rank],
      placement = root.placement
    if (placement && placement.rows !== rows) {
      rows = placement.rows
      sources = rowSources(rows)
      column = rows.farField
    }
    if (root.pages !== pages) {
      pages = root.pages
      node = pagesNode(pages)
    }
    const drawn = node ?? (placement && rowSourceAt(sources, placement.index))
    if (drawn !== source) {
      source = drawn
      far = !!drawn?.farField
    }
    if (!far && !(placement && column?.[placement.index] === 1)) continue
    words[rank >> 5] &= ~(1 << (rank & 31))
    count++
  }
  return count
}
