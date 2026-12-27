/**
 * THE PLACEMENTS' WORLD BOXES the probes follow (`modules/bounce/probes/probeSync.ts`), kept from call to call: a placement's box is its
 * mesh's local box (`DagRoot.localBox`) through the world it stands at, made again for a row marked since (`mark`), the rows whose box
 * moved listed, the extent found when asked. A row that has no local box, or stands parked, holds the empty box; an HLOD actor in no
 * slot (`../pack/packSlots.ts`) holds its own: the extent never follows the cells loaded.
 */
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { boxEmpty, boxTransform } from '../../../../../math/src/geometry/box.ts'
import { sameRange } from '../../../../../math/src/matrix/matrixElements.ts'
import { createChangedRuns } from '../../residency/ranges.ts'
import type { DagRoot, PackedDag } from '../types.ts'

/** The placements a change touched, as runs of rows: `count` `[first, last]` pairs. */
type MovedRows = {
  /** How many runs `pairs` holds. */
  readonly count: number
  /** The runs, `[first, last]` row pairs, first-inclusive and last-inclusive. */
  readonly pairs: ArrayLike<number>
}

/** The placements' world boxes: six world bounds a placement (an empty box for one that holds none), the runs of those that moved since
 *  the last call, and how many placements hold one. */
export type PlacementBoxes = {
  boxes: Float64Array
  moved: MovedRows
  placements: number
}

/** The extent of no box: three lower bounds then three upper, zeros. */
export const NO_PLACEMENT_EXTENT: readonly number[] = [0, 0, 0, 0, 0, 0]
/** No placement holds a box. */
export const NO_PLACEMENT_BOXES: PlacementBoxes = {
  boxes: new Float64Array(0),
  moved: { count: 0, pairs: new Int32Array(0) },
  placements: 0,
}

/** The extent of the boxes: its six edges, whether a box that held an edge moved since it was found
 *  (`stale`), whether it holds a box, and whether a box with a NaN bound was ever held (`eager`):
 *  NaN sticks to the edges until a fit, so from then on each call fits where it must. */
type Extent = { edges: number[]; stale: boolean; holds: boolean; eager: boolean }

/** Whether box `w`, before it changes, touches the extent: the extent is then found again. */
function onEdge(boxes: Float64Array, edges: number[], w: number) {
  for (let axis = 0; axis < 3; axis++)
    if (boxes[w * 6 + axis] === edges[axis] || boxes[w * 6 + 3 + axis] === edges[3 + axis])
      return true
  return false
}

/** The extent of every box, found again: zeros without a box. */
function fitExtent(extent: Extent, boxes: Float64Array, held: Uint8Array) {
  const { edges } = extent
  edges.fill(0)
  let first = true
  for (let w = 0; w < held.length; w++) {
    if (!held[w]) continue
    for (let axis = 0; axis < 3; axis++) {
      const low = boxes[w * 6 + axis],
        high = boxes[w * 6 + 3 + axis]
      edges[axis] = first ? low : Math.min(edges[axis], low)
      edges[3 + axis] = first ? high : Math.max(edges[3 + axis], high)
    }
    first = false
  }
  extent.holds = !first
  extent.stale = false
}

/** The sum of box `w`'s lower bounds: NaN where one is, which an axis's NaN makes both of its bounds
 *  (`boxTransform` folds its corners), or where an empty box has its infinities: ask of a held one. */
function sumLows(boxes: Float64Array, w: number) {
  const at = w * 6
  return boxes[at] + boxes[at + 1] + boxes[at + 2]
}

/** Box `w` held by the extent, which only grows. */
function growExtent(boxes: Float64Array, edges: number[], w: number) {
  for (let axis = 0; axis < 3; axis++) {
    edges[axis] = Math.min(edges[axis], boxes[w * 6 + axis])
    edges[3 + axis] = Math.max(edges[3 + axis], boxes[w * 6 + 3 + axis])
  }
}

/** The boxes held: which placements hold one, and how many. */
type Held = { has: Uint8Array; count: number }

/** Whether placement `w`'s row is parked: an HLOD actor in no slot has no root node either, whatever its row. */
const parkedRow = ({ rootNodes, rootBases }: PackedDag, root: DagRoot, w: number) =>
  rootNodes[w] === NO_INDEX && (rootBases[w] !== NO_INDEX || !!root.parked)

/** Placement `w`'s box made again in `boxes`, `box` the scratch; whether it moved (a world that left
 *  the box in place moved none). */
function rebox(
  packed: PackedDag,
  live: () => number,
  held: Held,
  boxes: Float64Array,
  box: Float64Array,
  w: number,
) {
  const root = packed.worldSources[w] as DagRoot | undefined
  const local = root?.localBox
  const at = w * 6
  const holds =
    w < live() && !!root && !!local && local[3] >= local[0] && !parkedRow(packed, root, w)
  if (!holds) {
    if (!held.has[w]) return false
    held.has[w] = 0
    held.count--
    boxEmpty(boxes, at)
    return true
  }
  boxTransform(box, 0, local!, 0, root!.world.elements)
  if (held.has[w] && sameRange(box, boxes, 6, 0, at)) return false
  if (!held.has[w]) {
    held.has[w] = 1
    held.count++
  }
  boxes.set(box, at)
  return true
}

/** What a tracker keeps between calls. */
type Tracking = {
  packed: PackedDag
  live: () => number
  held: Held
  boxes: Float64Array
  box: Float64Array
  extent: Extent
  movedBoxes: ReturnType<typeof createChangedRuns>
}

/** Placement `w`'s box made again, the extent kept or marked to be found again. */
function remake(t: Tracking, w: number) {
  const { held, boxes, extent } = t
  const edge = !extent.stale && !!held.has[w] && onEdge(boxes, extent.edges, w)
  if (!rebox(t.packed, t.live, held, boxes, t.box, w)) return
  t.movedBoxes.mark(w)
  if (!extent.eager && held.has[w] && Number.isNaN(sumLows(boxes, w))) extent.eager = true
  if (edge || extent.stale || !extent.holds || !held.has[w]) {
    extent.stale ||= edge || (!extent.holds && !!held.has[w])
    return
  }
  growExtent(boxes, extent.edges, w)
}

/** The boxes of the `slots` placements of `packed`, the `live()` first of them standing. */
export function createPlacementBoxes(packed: PackedDag, slots: number, live: () => number) {
  const boxes = new Float64Array(slots * 6),
    box = new Float64Array(6),
    held: Held = { has: new Uint8Array(slots), count: 0 }
  for (let w = 0; w < slots; w++) boxEmpty(boxes, w * 6)
  const boxed = createChangedRuns(),
    movedBoxes = createChangedRuns()
  const extent: Extent = { edges: [0, 0, 0, 0, 0, 0], stale: true, holds: false, eager: false }
  // Every row is to be boxed at the first call.
  for (let w = 0; w < slots; w++) boxed.mark(w)

  const state: Tracking = { packed, live, held, boxes, box, extent, movedBoxes }

  return {
    /** Row `w` was written — its world, its park —: its box is made again at the next `boxes`. */
    mark(w: number) {
      if (w >= 0 && w < slots) boxed.mark(w)
    },
    /** Rows `[from, to)` were appended. */
    markRange(from: number, to: number) {
      for (let w = Math.max(from, 0); w < Math.min(to, slots); w++) boxed.mark(w)
    },
    /** The first `count` of `rows` were written. */
    markRows(rows: ArrayLike<number>, count = rows.length) {
      for (let k = 0; k < count; k++) if (rows[k] >= 0 && rows[k] < slots) boxed.mark(rows[k])
    },
    /** The boxes made again for the rows marked since the last call, and the runs of those whose box moved:
     *  the work follows them, never the placements' count. */
    boxes(): PlacementBoxes {
      const { count, pairs } = boxed.runs()
      for (let r = 0; r < count; r++)
        for (let w = pairs[2 * r]; w <= pairs[2 * r + 1]; w++) remake(state, w)
      boxed.clear()
      if (extent.eager && extent.stale) fitExtent(extent, boxes, held.has)
      const moved = movedBoxes.runs()
      const result = {
        boxes,
        moved: { count: moved.count, pairs: moved.pairs },
        placements: held.count,
      }
      movedBoxes.clear()
      return result
    },
    /** The extent of the boxes as the last `boxes` left them, three lower bounds then three upper,
     *  zeros without a box: a walk of them all where a box on its edge moved since it was found. */
    extent(): readonly number[] {
      if (extent.stale) fitExtent(extent, boxes, held.has)
      return extent.edges.slice()
    },
    /** Bytes the CPU keeps: the boxes and the two changed lists' marks, a byte a row each. */
    hostBytes: boxes.byteLength + box.byteLength + 3 * slots,
  }
}
/** The tracker of the boxes, made. */
export type PlacementBoxesTracker = ReturnType<typeof createPlacementBoxes>
