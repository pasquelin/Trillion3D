import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import {
  isEmpty,
  movedList,
  noteMovedRank,
  takeMoved,
  type MovedList,
} from '../../placement/roots/rootMoves.ts'
import { joinedRanges, joinedSpans } from './runWrites.ts'
import { texelBytesOf } from '../../gpu/core/textureBytes.ts'
import {
  createRecordTexture,
  type RecordTexture,
  type TextureMaker,
} from '../../gpu/core/recordTexture.ts'
import { WORLD_TABLE } from './worlds/worldTable.ts'
import { copyPoses, POSE_FIELDS, submitCopies } from './poseCopies.ts'
import { createPoseFollows } from './poseFollows.ts'
import { adoptMarks, lowerMarks, type BornMark } from './bornMarks.ts'
import { keptBefore, runsWithin, type Renumbering } from '../../placement/ranks/rankMap.ts'

/** The previous poses' table: the worlds' layout, read by the same accessors (`worldTableWgsl`),
 *  under a name of its own. */
const PREVIOUS_POSES = { ...WORLD_TABLE, label: 'Trillion3D DAG previous poses' }
/** Words of a pose, its fields' texels: what the engine's write rule weighs a placement at
 *  (`joinedRanges`). */
const POSE_WORDS =
  (POSE_FIELDS.reduce((sum, field) => sum + WORLD_TABLE.fields[field], 0) *
    texelBytesOf(WORLD_TABLE.format)) /
  4

/** The poses of the placements `taken` names — joined into runs by the engine's write rule — copied,
 *  or all of the `count` where it names none. */
function copyMoved(
  encoder: GPUCommandEncoder,
  worlds: RecordTexture,
  table: RecordTexture,
  taken: ReturnType<typeof takeMoved>,
  count: number,
) {
  if (!taken) return copyPoses(encoder, worlds, table, 0, count)
  const runs = joinedRanges(taken, taken.length, POSE_WORDS)
  for (let r = 0; r < runs; r++) {
    const first = joinedSpans[r * 2]
    copyPoses(encoder, worlds, table, first, joinedSpans[r * 2 + 1] - first + 1)
  }
}

/** What the kept poses are copied from and into: the worlds' table and theirs, laid out for `count`
 *  placements of which the cut holds `held()` now, those moved since the last copy, the follows of
 *  the instances that took another slot (`poseFollows.ts`), whether a view of the frame is being
 *  drawn (`drawing`: its newcomers posed, `posed`) and whether one was drawn — submitted — since the
 *  last copy (`drawn`) — the first frame copies as one that follows a drawn frame. */
export type Kept = {
  device: GPUDevice
  worlds: RecordTexture
  table: RecordTexture
  count: number
  held: () => number
  moved: MovedList
  follows: ReturnType<typeof createPoseFollows>
  drawing: boolean
  drawn: boolean
  /** The first rank of the placements made since the last drawn frame — appended, or added by the
   *  cut that replaced another —, its table's count for none: no pyramid of that frame saw them. */
  bornFirst: number
  /** The marks of the views whose pyramid is drawn at frames of their own (`./bornMarks.ts`). */
  marks: BornMark[]
}

/**
 * `k`, the kept poses of a cut that replaces the one `older` keeps, takes what that one holds of
 * the placements both hold, at once, before the frame's keep — by rank where the cut replaces the
 * other as its growth (`../../frame/prepare/cut.ts`, `adoptCut`), which keeps each placement at its
 * rank and appends the new ones after them; run by run where it was packed over the placements a
 * compaction keeps (`ranks`, `../../placement/ranks/rankMap.ts`), each at its new rank: its kept
 * poses — the worlds they were kept from were copied first (`adoptWorlds`), the last drawn
 * frame's poses until the frame sends one, where the new worlds would hold the placements a parent
 * composes as they stood when they were packed, frames before, till their first roots pass, after
 * the keep, which copies from them and the follows read
 * (`../../placement/compose/gpuComposeEncode.ts`) —; the follows it was told and has not copied yet;
 * and whether a view was drawn since its last copy — a frame held since leaves its kept poses,
 * those follows copied in, as they are. Every pose is copied again at the next keep after a drawn
 * frame, whichever moved since. The placements it adds were drawn at no pose: each takes its own
 * as the first frame that draws it posed it (`poseFollows.ts`, `arrive`), never the one it was
 * packed at.
 */
function adoptKept(k: Kept, older: Kept, ranks?: Renumbering) {
  const before = older.held()
  copyHeld(k, older, ranks, older.table, k.table)
  // The follows name the placements by rank: a compaction's new ranks hold none of them.
  if (!ranks) k.follows.adopt(older.follows.held(), before)
  k.follows.arrive(ranks ? keptBefore(ranks, before) : before, k.held())
  k.moved.whole = true
  k.drawing = older.drawing
  k.drawn = older.drawn
  // Those the older one held made since the last drawn frame, at their new ranks, and those it
  // adds behind them.
  const born = Math.min(older.bornFirst, before)
  k.bornFirst = ranks ? keptBefore(ranks, born) : born
  k.marks = adoptMarks(older.marks, before, ranks)
}

/** The poses `from` holds of the placements `older` holds — never the room its tables keep: past
 *  them it holds none — copied into `to`, at once: by rank, or run by run where a compaction kept
 *  them (`ranks`), each at its new rank, within `k`'s placements. How many of `k`'s first
 *  placements took one. */
function copyHeld(
  k: Kept,
  older: Kept,
  ranks: Renumbering | undefined,
  from: RecordTexture,
  to: RecordTexture,
) {
  const before = older.held()
  if (!ranks) {
    const n = Math.min(before, k.count)
    if (n > 0) submitCopies(k.device, (encoder) => copyPoses(encoder, from, to, 0, n))
    return Math.max(0, n)
  }
  const { runs, runCount } = runsWithin(ranks, before)
  /** The placements of run `r` within `k`'s room. */
  const lengthOf = (r: number) => Math.min(runs[r * 3 + 2], k.count - runs[r * 3 + 1])
  let kept = 0
  for (let r = 0; r < runCount; r++) if (lengthOf(r) > 0) kept = runs[r * 3 + 1] + lengthOf(r)
  // No run within the room: no command buffer sent for nothing.
  if (!kept) return kept
  submitCopies(k.device, (encoder) => {
    for (let r = 0; r < runCount; r++)
      if (lengthOf(r) > 0) copyPoses(encoder, from, to, runs[r * 3], lengthOf(r), runs[r * 3 + 1])
  })
  return kept
}

/** The poses the last drawn frame drew, those that moved since the last copy — none where no view
 *  was drawn since (`Kept.drawn`) —, then the follows named since: copied at once, in one command
 *  buffer, before the frame that calls it sends a pose. The frame's poses are not drawn yet. */
function keepPoses(k: Kept) {
  const kept = k.drawn && !isEmpty(k.moved),
    following = k.follows.pending()
  k.drawn = k.drawing = false
  if (!kept && !following) return
  submitCopies(k.device, (encoder) => {
    if (kept) copyMoved(encoder, k.worlds, k.table, takeMoved(k.moved), k.count)
    if (following) k.follows.copy(encoder)
  })
}

/** A view of the frame is being drawn (`Kept.drawing`): its newcomers are posed as its cut syncs
 *  its tables (`posed`), its kept poses left as they are till one is submitted (`noteDrawn`); the
 *  follows named before it are a drawn frame's from now on, once a frame. */
function noteDrawing(k: Kept) {
  if (!k.drawing) k.follows.drawn()
  k.drawing = true
}

/** A view of the frame was drawn — submitted — at the poses the worlds' table holds: the next
 *  frame keeps them (`keepPoses`). A frame asked and not drawn calls none: its kept poses stand. */
function noteDrawn(k: Kept) {
  noteDrawing(k)
  k.drawn = true
  k.bornFirst = k.count
}

/** Placements `[first, first + n)` take their pose as `k`'s worlds' table holds it, at once: made
 *  since the last drawn frame (`Kept.bornFirst`). */
function bornPoses(k: Kept, first: number, n: number) {
  if (n <= 0) return
  k.bornFirst = Math.min(k.bornFirst, first)
  lowerMarks(k.marks, first)
  submitCopies(k.device, (encoder) => copyPoses(encoder, k.worlds, k.table, first, n))
}

/** A table made: its first frame copies as one that follows a drawn frame. */
const DRAWN = { drawing: true, drawn: true } as const

/** The previous poses' table of `count` placements, made by `make`: read by the passes, copied
 *  into, and copied from by the cut that replaces this one (`adopt`). */
const previousTable = (device: GPUDevice, count: number, make?: TextureMaker) =>
  createRecordTexture(
    device,
    PREVIOUS_POSES,
    count,
    GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
    make,
  )

/**
 * THE POSES THE LAST DRAWN FRAME DREW, at which every view's next main pass projects a box under its
 * previous image's matrix, against the pyramid that image built (`shader/occlusionWgsl.ts`,
 * `placedBefore`), and from which the velocity measures how far a placement moved since
 * (`../../post/taa/nearestSurfaceWgsl.ts`, `placementMotion`): a record table of the worlds' layout
 * (`worlds/worldTable.ts`), each placement's matrix and exact translation as the worlds' table held
 * them when the last drawn frame — its main view's image and those of the views drawn after it — was
 * drawn. The views of a frame draw at the one set of poses, so one table serves them all.
 *
 * The poses are copied on the GPU when the frame after a drawn one opens, before it sends a pose of
 * its own (`keep`, `../../frame/render/render.ts`), in a command buffer of their own: those of the
 * placements whose pose moved since the last copy — a host send, a parent's composition (`moved`),
 * the engine's one moved list (`../../placement/roots/rootMoves.ts`), every placement at the first
 * frame —, joined into runs by the engine's write rule (`joinedRanges`), each run's two fields a few
 * rectangles of texels (`RecordTexture.copyTexels`). Every other pose stands, as the placement did.
 * A frame held — none of its views drawn (`drawn`), or asked and none submitted — leaves the table
 * as it is, its moves kept for the copy after the next drawn frame: the table holds the poses the last image drew, never those of
 * a frame no image showed. A view drawn less often than its frame measures from these poses as every
 * other view does: the scene keeps one previous pose a placement, whichever view drew it last.
 * A placement made — the whole table, or those a growth appends (`born`) — takes its pose at once,
 * behind the writes that sent it: it was drawn at no other; a cut made anew over the placements of
 * the one it replaces takes that one's kept poses and worlds of them (`adopt`, `adoptKept`), each
 * at the rank a compaction gave it. Those made since the last drawn frame — appended behind the
 * others, as a growth adds them — are the ranks from `bornFirst` on until a frame is drawn: no
 * pyramid of that frame saw them, and the occlusion sees them (`shader/occlusionWgsl.ts`).
 *
 * An instance that took another slot of its object since the last drawn frame takes the pose the
 * placement of that slot holds here, copied behind the moved poses as the frame opens; one new to
 * its slot takes its own once the drawn frame posed it (`follow`, `posed`, `poseFollows.ts`).
 * `held` says how many of the `count` placements the tables are laid out for the cut holds now:
 * those alone a cut that replaces it takes.
 */
export function createPreviousPoses(
  device: GPUDevice,
  worlds: RecordTexture,
  count: number,
  make?: TextureMaker,
  held: () => number = () => count,
) {
  const table = previousTable(device, count, make)
  /** The placements moved since a frame last kept them: every one at first — a composition writes
   *  its roots' poses into a cut's new worlds before that cut's first image, and names none
   *  (`../../placement/compose/gpuComposeEncode.ts`). */
  const moved = movedList()
  const follows = createPoseFollows(device, worlds, table, count, moved)
  const made = { device, worlds, table, count, held, moved, follows }
  const kept: Kept = { ...made, ...DRAWN, bornFirst: 0, marks: [] }
  bornPoses(kept, 0, count)
  return joined({
    /** The record table the cut's group binds (`shader/bindings.ts`, `previous`). */
    table,
    /** The placements it holds a pose of. */
    count,
    /** What it copies from and into, for the cut that replaces it to take (`adopt`). */
    kept,
    /** What `older`, the kept poses of the cut this one replaces, holds of the placements both
     *  hold, taken at once (`adoptKept`), at the ranks a compaction gave them (`ranks`). */
    adopt: (older: { kept: Kept }, ranks?: Renumbering) => adoptKept(kept, older.kept, ranks),
    /** The worlds `older` holds of the placements both hold, copied into these worlds at once, at
     *  the ranks a compaction gave them (`ranks`): how many of the first placements took theirs. */
    adoptWorlds: (older: { kept: Kept }, ranks?: Renumbering) =>
      copyHeld(kept, older.kept, ranks, older.kept.worlds, worlds),
    /** Placement `w`, whose pose a send or a composition moved. */
    moved: (w: number) => noteMovedRank(moved, w),
    born: (first: number, n: number) => bornPoses(kept, first, n),
    /** Placements `[first, end)` a growth appended take their own pose as the first frame that
     *  draws them posed it (`poseFollows.ts`, `arrive`). */
    arrive: follows.arrive,
    /** Placements `pairs[2i]` hold, since the last send, the instance placement `pairs[2i + 1]`
     *  held — -1, one new to its slot —, `n` pairs (`poseFollows.ts`). */
    follow: follows.follow,
    /** A view of this frame is being drawn at the worlds' poses (`noteDrawing`): newcomers posed. */
    drawing: () => noteDrawing(kept),
    /** One was submitted at them (`noteDrawn`): the next frame keeps them (`keep`). */
    drawn: () => noteDrawn(kept),
    /** The first placement made since the last drawn frame (`Kept.bornFirst`). */
    get bornFirst() {
      return kept.bornFirst
    },
    /** Whether a pose moved since the last copy: the worlds' table and this one differ. */
    get moving() {
      return !isEmpty(moved)
    },
    /** The poses the last drawn frame drew and the follows named since, copied (`keepPoses`). */
    keep: () => keepPoses(kept),
    /** The drawn frame's poses are on the GPU (`runtime/runtime.ts`, `syncTables`): its newcomers
     *  take theirs; none in a frame no view was drawn in. */
    posed() {
      if (kept.drawing) follows.posed()
    },
  })
}
