import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { UNBOUNDED_EXTENT } from '../../../geometry/dag/placement/rootReach.ts'
// What a writer of the poses in the scene trace's table holds (`sceneTracePoses.ts`), and how its words reach the table.
import { ceilDiv, nextPow2 } from '../../../../../math/src/scalar/integers.ts'
import { POSE_DIFFERS, type KeptPose } from './keptPoses.ts'
import type { PosedMesh } from './poseSource.ts'
import { POSE_PLACE } from './sceneTracePoseLayout.ts'

/** The words the poses are sent by: a pose that moved sends the blocks it lies in, joined to the next ones as every table's are (`writeRanges`). */
export const POSE_BLOCK = 64

/** What a writer of poses holds (`posesWriter`): each placement's word, as written last, the poses, and the copies of the palettes the
 *  GPU poses — the pool's float, the table's word and the floats, three words each. */
export type PosesHeld = {
  readonly at: number
  readonly placements: number
  readonly room: number
  readonly index: Uint32Array<ArrayBuffer>
  /** The words of the index after the placements', how far each that moved reached. */
  readonly reaches: Float32Array<ArrayBuffer>
  readonly written: Uint32Array<ArrayBuffer>
  /** The poses, grown as an image's ask: the posed meshes after them, from the end of the room down, are the GPU's alone. */
  poses: Uint32Array<ArrayBuffer>
  floats: Float32Array
  readonly copies: Uint32Array
  /** The blocks of the poses (`POSE_BLOCK`) that differ from what the table holds, increasing. */
  blocks: Int32Array
  /** The placements whose posed mesh is to be written before the next rays, by rank. */
  readonly stale: Map<number, PosedMesh>
  /** Where the posed mesh laid last begins in the room: the next one ends there. */
  meshes: number
  /** Each posed placement's pose as written last, by rank. */
  readonly kept: Map<number, KeptPose>
  copied: number
  blocked: number
  used: number
  /** The images written, and the most a pose of this one differs from the last by (`POSE_DIFFERS`). */
  image: number
  differs: number
  /** Whether the waves stay those written last (`posesWriter`.`write`). */
  holdWaves: boolean
  /** The views whose images it wrote, held weakly, each with the placements whose pose moved by more than its waves, or was lost, since its last
   *  image, whichever view's image wrote it, and how far each reached at most meanwhile. */
  readonly views: { readonly view: WeakRef<object>; readonly moved: Map<number, number> }[]
  /** The compactions of the ranks when the last image was written (the layout's `ranksEpoch`): one more, and a rank names another placement. */
  epoch: number
  /** Whether a pose moved since the last image of the view this one is. */
  told: boolean
  /** The ranks whose word the index holds, as written last. */
  ranks: readonly number[]
}

/** Lists the blocks the `count` words of the poses from `from` lie in: the poses come one after the other. */
export function listBlocks(held: PosesHeld, from: number, count: number) {
  const { blocks } = held
  const last = Math.floor((from + count - 1) / POSE_BLOCK)
  const listed = held.blocked ? blocks[held.blocked - 1] : -1
  for (let k = Math.max(Math.floor(from / POSE_BLOCK), listed + 1); k <= last; k++)
    blocks[held.blocked++] = k
}

/** The room of the poses made to hold `words` words: those written keep their place. */
export function growPoses(held: PosesHeld, words: number) {
  if (words <= held.poses.length) return
  const poses = new Uint32Array(Math.min(nextPow2(words), held.room))
  poses.set(held.poses)
  held.poses = poses
  held.floats = new Float32Array(poses.buffer)
  const { blocks } = held
  held.blocks = new Int32Array(ceilDiv(poses.length, POSE_BLOCK))
  held.blocks.set(blocks)
}

/** The placements' words from `at` of the index that differ from the table's, among those of `held`'s last ranks and of `ranks`: the first and the last of them, and
 *  whether one places another pose, or none, where it only says otherwise whether it moved. */
export function changedWords(
  { index, written, ranks: before }: PosesHeld,
  ranks: readonly number[],
  at: number,
) {
  let first = Infinity,
    last = -1,
    placed = false
  for (const list of [before, ranks])
    for (const rank of list) {
      const k = at + rank
      if (index[k] === written[k]) continue
      first = Math.min(first, k)
      last = Math.max(last, k)
      placed ||= (index[k] & POSE_PLACE) !== (written[k] & POSE_PLACE)
    }
  return { first, last, placed }
}

/** Sends the words of the index from `first` to `last` to `table`, none where `last` is negative. */
export function sendIndex(
  { at, index, written }: PosesHeld,
  device: GPUDevice,
  table: GPUBuffer,
  { first, last }: { first: number; last: number },
) {
  if (last < 0) return
  device.queue.writeBuffer(table, (at + first) * 4, index, first, last + 1 - first)
  written.set(index.subarray(first, last + 1), first)
}

/** What views still to be told waited for, by ranks that a compaction gave to other placements, let go before the image's poses are laid; then, over what the
 *  image itself notes, told anew: every posed placement moved, as far as any had reached, and every one of the `count` placed where a view waited for one with no
 *  pose left. Which one a rank named is no longer known. */
export function renumberMoved({ views, kept }: PosesHeld, count: number) {
  let far = 0
  for (const { reach } of kept.values()) far = Math.max(far, reach)
  const waiting = views.flatMap(({ moved }) => {
    if (!moved.size) return []
    const lost = [...moved.keys()].some((rank) => !kept.has(rank))
    for (const reach of moved.values()) far = Math.max(far, reach)
    moved.clear()
    return { moved, lost }
  })
  far = Math.min(far, UNBOUNDED_EXTENT)
  return () => {
    for (const { moved, lost } of waiting)
      for (const rank of lost ? Array(count).keys() : kept.keys())
        moved.set(rank, clamp(kept.get(rank)?.reach ?? 0, far, UNBOUNDED_EXTENT))
  }
}

/** What a writer of `room` words of poses after `placements` words at `at` holds before its first image. */
export function newHeld(at: number, placements: number, room: number): PosesHeld {
  const poses = new Uint32Array(0),
    index = new Uint32Array(2 * placements)
  return {
    at,
    placements,
    room,
    poses,
    floats: new Float32Array(poses.buffer),
    index,
    reaches: new Float32Array(index.buffer, placements * 4),
    written: new Uint32Array(2 * placements),
    copies: new Uint32Array(3 * placements),
    blocks: new Int32Array(0),
    stale: new Map(),
    meshes: room,
    kept: new Map(),
    copied: 0,
    blocked: 0,
    used: 0,
    image: 0,
    differs: POSE_DIFFERS.none,
    holdWaves: false,
    views: [],
    epoch: 0,
    told: false,
    ranks: [],
  }
}
