import { resized } from '../../../../math/src/sequence/resized.ts'
import { noteMovedRank, type MovedList } from '../../placement/roots/rootMoves.ts'
import type { RecordTexture } from '../../gpu/core/recordTexture.ts'
import { createChangedRuns, type ChangedRuns } from '../residency/ranges.ts'
import { copyPoses, submitCopies } from './poseCopies.ts'

/**
 * THE POSES THE INSTANCES THAT TOOK ANOTHER SLOT FOLLOW (#1598), in the poses the last drawn frame
 * drew (`previousPoses.ts`). An instance that took another slot of its object since that frame — a
 * placement whose row now holds the instance another row held (`follow`,
 * `../../session/world/poses/poseSlots.ts`) — takes that placement's pose there: copied from the
 * worlds' table as the frame opens (`copy`, the kept poses' `keep`), behind the copies of the moved
 * poses and ahead of every pose the frame sends — the worlds' table then holds the last drawn
 * frame's poses, a held frame sending none (`../../frame/render/render.ts`: the hold comes before
 * `uploadWorlds`) —, its motion then its object's own. One new to its slot (`NEWCOMER`) takes its
 * own pose once the drawn frame posed it (`posed`): after the host's sends and the composition's
 * pass, before the cut and every reader. Both stand until the copy after the next drawn frame, held
 * frames between, each placement noted moved for it; a follow named after another one no drawn
 * frame drew since reads that one's source — the last drawn frame's, whatever the sends between.
 */

/** What a follow names for an instance new to its slot: no placement, its previous pose its own as
 *  the frame that draws it first posed it. */
export const NEWCOMER = -1

/**
 * The follows named since the last drawn frame: per placement, the placement whose pose at that
 * frame is its previous one — `NEWCOMER`, its own pose at the next drawn frame —, read where it was
 * named since that frame (`stamp` at `epoch`); the follows to copy as the next frame opens
 * (`noted`), and the newcomers to copy once the next drawn frame posed them (`fresh`).
 */
type Follows = {
  source: Int32Array
  stamp: Int32Array
  /** The drawn frames since they were made, from 1: a stamp of 0 names nothing. */
  epoch: number
  noted: ChangedRuns
  fresh: ChangedRuns
  /** Scratch: a batch's sources, each read before any of the batch is written (`noteFollows`);
   *  the newcomers a drawn frame copies (`dueNewcomers`). */
  scratch: Int32Array
}

const createFollows = (count: number): Follows => ({
  source: new Int32Array(count),
  stamp: new Int32Array(count),
  epoch: 1,
  noted: createChangedRuns(),
  fresh: createChangedRuns(),
  scratch: new Int32Array(16),
})

/**
 * Placements `pairs[2i]` hold, since the last send, the instance placement `pairs[2i + 1]` held —
 * `NEWCOMER`, one new to its slot —, `n` pairs: each placement's source at the last drawn frame is
 * the one its named placement was given since that frame (a send no drawn frame drew: `stamp` at
 * `epoch`), else the named one itself — read for the whole batch before any of it is written, so a
 * swap names each by the other's —; a newcomer's source is none, and so is one named after a
 * newcomer. Each is noted to copy: a follow as the next frame opens, a newcomer once a drawn frame
 * posed it. `weak`, each only where none was named since that frame: an arrival the session's
 * follows, named first, say more of (`createPoseFollows`, `follow`).
 */
function noteFollows(f: Follows, pairs: Int32Array, n: number, count: number, weak: boolean) {
  const resolved = (f.scratch = resized(f.scratch, n))
  for (let i = 0; i < n; i++) {
    const from = pairs[2 * i + 1]
    if (from < 0 || from >= count) resolved[i] = NEWCOMER
    else resolved[i] = f.stamp[from] === f.epoch ? f.source[from] : from
  }
  for (let i = 0; i < n; i++) {
    const to = pairs[2 * i]
    if (to < 0 || to >= count || (weak && f.stamp[to] === f.epoch)) continue
    f.source[to] = resolved[i]
    f.stamp[to] = f.epoch
    if (resolved[i] === NEWCOMER) f.fresh.mark(to)
    else f.noted.mark(to)
  }
}

/**
 * The follows noted since the last copy (`Follows.noted`) copied in `encoder`: each placement takes
 * the pose its source holds in the worlds' table, a run of placements whose sources run alike one
 * copy; each is noted moved, so the copy after the next drawn frame takes its own pose there again.
 * A newcomer, or a follow a drawn frame drew since it was named, copies nothing.
 */
function copyFollows(
  encoder: GPUCommandEncoder,
  worlds: RecordTexture,
  table: RecordTexture,
  f: Follows,
  moved: MovedList,
) {
  const taken = f.noted.take()
  let first = 0,
    from = 0,
    n = 0
  for (let i = 0; i < taken.length; i++) {
    const at = taken[i],
      source = f.source[at]
    if (f.stamp[at] !== f.epoch || source === NEWCOMER) continue
    noteMovedRank(moved, at)
    if (n && at === first + n && source === from + n) {
      n++
      continue
    }
    if (n) copyPoses(encoder, worlds, table, from, n, first)
    first = at
    from = source
    n = 1
  }
  if (n) copyPoses(encoder, worlds, table, from, n, first)
}

/**
 * The newcomers a drawn frame copies (`Follows.fresh`): those named before it — a stamp one
 * `epoch` back — and still newcomers, into `f.scratch`, increasing; their count. Those named since
 * it — a flush between the frame and the next one's open — stay for the next drawn frame.
 */
function dueNewcomers(f: Follows) {
  const taken = f.fresh.take()
  const due = (f.scratch = resized(f.scratch, taken.length))
  let n = 0
  for (let i = 0; i < taken.length; i++) {
    const at = taken[i]
    if (f.source[at] !== NEWCOMER) continue
    if (f.stamp[at] === f.epoch) f.fresh.mark(at)
    else if (f.stamp[at] === f.epoch - 1) due[n++] = at
  }
  return n
}

/**
 * The follows `older` — those of the cut this one replaces — holds of its first `n` placements,
 * taken as `f`'s: a cut replaces another only as its growth, which keeps each placement at its rank
 * (`previousPoses.ts`, `adopt`), so a follow named before the swap and not copied yet still names
 * its source here, at the same drawn frame. A scene streaming in grows its cut image after image:
 * without them, every instance that took another slot in those images moved by the gap between two
 * instances.
 */
function adoptFollows(f: Follows, older: Follows, n: number) {
  f.source.set(older.source.subarray(0, n))
  f.stamp.set(older.stamp.subarray(0, n))
  f.epoch = older.epoch
  const runs: [ChangedRuns, ChangedRuns][] = [
    [older.noted, f.noted],
    [older.fresh, f.fresh],
  ]
  for (const [from, into] of runs) {
    const taken = from.take()
    for (let i = 0; i < taken.length && taken[i] < n; i++) into.mark(taken[i])
  }
}

/** The poses of the `n` increasing placements of `ranks`, `n` at least one, copied in `encoder`
 *  from the worlds' table to `table` at the same placements: a run of consecutive ones one copy,
 *  never a placement between two runs. */
function copyRanks(
  encoder: GPUCommandEncoder,
  worlds: RecordTexture,
  table: RecordTexture,
  ranks: Int32Array,
  n: number,
) {
  let first = ranks[0],
    run = 1
  for (let i = 1; i < n; i++) {
    if (ranks[i] === first + run) {
      run++
      continue
    }
    copyPoses(encoder, worlds, table, first, run)
    first = ranks[i]
    run = 1
  }
  copyPoses(encoder, worlds, table, first, run)
}

/**
 * The follows of `table`, the kept poses of `count` placements, taken from `worlds`, each copied
 * follow noted in `moved` (see the module). Their tables are made at the first follow: a scene
 * whose instances keep their slots holds none.
 */
export function createPoseFollows(
  device: GPUDevice,
  worlds: RecordTexture,
  table: RecordTexture,
  count: number,
  moved: MovedList,
) {
  let follows: Follows | undefined
  return {
    /** Placements `pairs[2i]` hold the instance placement `pairs[2i + 1]` held, `n` pairs
     *  (`noteFollows`); `weak`, placements shown again, their row parked till now — a pose no
     *  drawn frame showed, another's for a row another placement takes
     *  (`../../placement/webgpuPlacements.ts`, `arrives`) —: newcomers, unless the session named
     *  their source since the last drawn frame. */
    follow: (pairs: Int32Array, n: number, weak = false) => {
      if (n > 0) noteFollows((follows ??= createFollows(count)), pairs, n, count, weak)
    },
    /** Placements `[first, end)`, made since the last drawn frame — a growth's, at the poses it
     *  packed or appended, frames old on a slow device —, arrive (`follow`, `weak`): each takes
     *  its own pose as the first frame that draws it posed it, unless the session named its source
     *  since the last drawn frame. */
    arrive(first: number, end: number) {
      const n = Math.min(end, count) - first
      if (n <= 0) return
      const pairs = new Int32Array(n * 2).fill(NEWCOMER)
      for (let i = 0; i < n; i++) pairs[2 * i] = first + i
      noteFollows((follows ??= createFollows(count)), pairs, n, count, true)
    },
    /** A frame was drawn: the follows named before it are a drawn frame's from now on. */
    drawn() {
      if (follows) follows.epoch++
    },
    /** The follows held, for the cut that replaces this one to take (`adopt`). */
    held: () => follows,
    /** The follows `older` holds of the placements both cuts hold, `n` of them, taken as these
     *  (`adoptFollows`). */
    adopt(older: Follows | undefined, n: number) {
      if (older && n > 0)
        adoptFollows((follows ??= createFollows(count)), older, Math.min(n, count))
    },
    /** Whether follows wait for the next frame's open. */
    pending: () => !!follows?.noted.count,
    /** The follows waiting, copied in `encoder` (`copyFollows`). */
    copy(encoder: GPUCommandEncoder) {
      if (follows) copyFollows(encoder, worlds, table, follows, moved)
    },
    /** A drawn frame's poses are on the GPU: the newcomers named before it take theirs at once
     *  (`dueNewcomers`). */
    posed() {
      if (!follows?.fresh.count) return
      const f = follows,
        due = dueNewcomers(f)
      if (due) submitCopies(device, (encoder) => copyRanks(encoder, worlds, table, f.scratch, due))
    },
  }
}
