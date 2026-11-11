import { grownLength } from '../../../math/src/sequence/resized.ts'
import { batchBuffer, type BatchBuffer } from '../geometry/decode/batchLot.ts'

/**
 * A LIST OF 32-BIT INTEGERS grown to the longest asked, never cut: the tables and lists a kernel
 * reads where they live (`../geometry/streaming/hostRanks.ts`), or their twin on the heap for the
 * lists no kernel reads. Its room is `view`, its count the caller's.
 *
 * In the arena, a list is one block of the batches' buffer (`batchBuffer`, `./wasmArena.ts`): `view`
 * is fetched again at each read — a growth of the module's memory never leaves it stale — and
 * `offset` is what a kernel reads it by.
 * Room is reserved at the first `fit` that asks some, so a list made where the module has not
 * arrived yet holds none until then; a larger room is a new block, the old one freed.
 */
export type Ints = {
  readonly view: Int32Array
  /** The list's byte offset in the module's memory, 0 while it holds no room; -1 on the heap. */
  readonly offset: number
  /** Room for `length` integers at least, its first `kept` carried over, the rest zero. */
  fit(length: number, kept?: number): void
  /** The room given back: what the list held is gone. */
  release(): void
}

const NONE = new Int32Array(0)

/** The room a list on the heap starts with. */
const HEAP_ROOM = 8

/** A list on the heap, `HEAP_ROOM` integers of room until a `fit` asks more. */
export function heapInts(): Ints {
  let view = new Int32Array(HEAP_ROOM)
  return {
    get view() {
      return view
    },
    offset: -1,
    fit(length: number, kept = 0) {
      if (view.length >= length) return
      const next = new Int32Array(grownLength(view.length, length))
      next.set(view.subarray(0, kept))
      view = next
    },
    release: () => void (view = NONE),
  }
}

/** A list in the arena of the module arrived (`batchBuffer`), no room until a `fit`. */
export function arenaInts(): Ints {
  let arena: BatchBuffer | null = null
  const block = () => arena!.blocks()[0]
  return {
    get view() {
      return arena ? (block().view as Int32Array) : NONE
    },
    get offset() {
      return arena ? block().offset : 0
    },
    fit(length: number, kept = 0) {
      const room = arena ? block().view.length : 0
      if (room >= length) return
      const next = batchBuffer([{ type: 'i32', length: grownLength(room, length) }])
      if (!next) throw new Error(`WASM_INTS_MEMORY: the module refused ${length} integers`)
      // Read after the reservation, which may have grown the memory under the old block's view.
      if (kept && arena) next.blocks()[0].view.set(block().view.subarray(0, kept))
      arena?.release()
      arena = next
    },
    release() {
      arena?.release()
      arena = null
    },
  }
}
