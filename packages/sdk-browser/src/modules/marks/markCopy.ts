// The tyre marks' nodes on the GPU (`markGpu.ts`): the ring's copy and the heads' own, what each
// holds, and the writes that bring them in line with the world's ring.
import { resized } from '../../../../math/src/sequence/resized.ts'
import { MARK_NODE_WORDS } from '../../../../sdk-core/src/modules/marks/ring/markLayout.ts'
import type { MarkStore } from '../../../../sdk-core/src/modules/marks/ring/markStore.ts'
import { writeMarkHeads } from '../../../../sdk-core/src/modules/marks/ring/markHeads.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { sizedBuffer } from '../../gpu/core/sizedBuffer.ts'

/** Bytes of a node. */
const NODE_BYTES = MARK_NODE_WORDS * 4
/** The heads the heads' copy holds room for at first; past it, the engine's growth
 *  (`sizedBuffer`). */
const FIRST_HEADS = 8

/** The nodes' copies on the GPU, their buffers labelled from `label`. The ring's, of the ring's
 *  capacity — made again where it changes, written whole then —, and what it holds of the ring: the
 *  nodes laid up to `sent`, under the marks' revision `revision`. The heads' own (`room` of them,
 *  `written` as the CPU writes them), grown by the engine's rule for a buffer the CPU grows
 *  (`sizedBuffer`), so more heads never make the ring again nor send it whole. */
export function nodeCopy(device: GPUDevice, label: string) {
  // The usage of both copies: read by the program, written by the queue. WebGPU's flags are read
  // here, never at the module's load, which runs where there is no WebGPU (a test under Node).
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  const copy = {
    ring: undefined as GPUBuffer | undefined,
    capacity: 0,
    heads: undefined as GPUBuffer | undefined,
    room: 0,
    written: new Float32Array(0),
    sent: 0,
    revision: -1,
    /** A ring for `store`'s capacity, made again, empty: the whole ring sent next. */
    fitRing(store: MarkStore) {
      if (copy.ring) retire(device, copy.ring)
      copy.capacity = store.capacity
      copy.ring = device.createBuffer({
        label: `${label} nodes`,
        size: copy.capacity * NODE_BYTES,
        usage,
      })
      copy.sent = 0
      copy.revision = -1
    },
    /** Room for `heads` heads, `FIRST_HEADS` at least: the heads' buffer grown where it holds
     *  fewer (`sizedBuffer`, never under what it is asked), the CPU's words to its size by the
     *  engine's rule (`resized`). */
    fitHeads(heads: number) {
      const bytes = Math.max(heads, FIRST_HEADS) * NODE_BYTES
      copy.heads = sizedBuffer(device, copy.heads, bytes, usage, `${label} heads`)
      copy.room = Math.floor(copy.heads.size / NODE_BYTES)
      copy.written = resized(copy.written, copy.room * MARK_NODE_WORDS)
    },
    release() {
      if (copy.ring) retire(device, copy.ring)
      if (copy.heads) retire(device, copy.heads)
      copy.ring = copy.heads = undefined
      copy.capacity = copy.room = copy.sent = 0
      copy.written = new Float32Array(0)
      copy.revision = -1
    },
  }
  return copy
}

/** The nodes' copies of a device (`nodeCopy`). */
export type NodeCopy = ReturnType<typeof nodeCopy>

/** The heads of `store`'s strips under way written into `copy`'s, which grows to hold them
 *  (`fitHeads`), the ring's made at its capacity (`fitRing`); how many it holds. */
export function copyHeads(copy: NodeCopy, store: MarkStore) {
  if (!copy.ring || copy.capacity !== store.capacity) copy.fitRing(store)
  const heads = writeMarkHeads(store, copy.written, copy.room)
  if (copy.heads && heads <= copy.room) return heads
  copy.fitHeads(heads)
  return writeMarkHeads(store, copy.written, copy.room)
}

/** Sends the nodes `store` laid since `copy` last held them — the ring's new range, in two writes
 *  where it wraps, the whole ring where it went round —, then `heads` heads into their own copy. */
export function sendNodes(device: GPUDevice, copy: NodeCopy, store: MarkStore, heads: number) {
  const buffer = copy.ring!,
    nodes = store.nodes,
    { capacity } = store
  if (copy.revision !== store.revision) {
    copy.revision = store.revision
    copy.sent = 0
  }
  const owed = store.laid - copy.sent
  if (nodes && owed > 0) {
    const from = owed >= capacity ? 0 : copy.sent % capacity,
      count = Math.min(owed, capacity),
      first = Math.min(count, capacity - from)
    device.queue.writeBuffer(
      buffer,
      from * NODE_BYTES,
      nodes,
      from * MARK_NODE_WORDS,
      first * MARK_NODE_WORDS,
    )
    if (count > first)
      device.queue.writeBuffer(buffer, 0, nodes, 0, (count - first) * MARK_NODE_WORDS)
  }
  copy.sent = store.laid
  if (heads) device.queue.writeBuffer(copy.heads!, 0, copy.written, 0, heads * MARK_NODE_WORDS)
}
