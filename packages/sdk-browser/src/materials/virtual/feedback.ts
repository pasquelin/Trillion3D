/**
 * Virtual-texture image feedback: what the pixels ASKED for, tile by tile.
 *
 * Each pixel posts in the feedback target the rank of the tile it wants, and a compute pass
 * (`../../modules/virtualTextures/reduce.ts`) counts one in 256, listing each tile the first time it is counted. At the end
 * of the image a second pass gathers each listed tile's count, zeroing its counter, and the list
 * alone is copied into a readback buffer: the tiles asked and their weights, never the table of every
 * tile. The read is asynchronous and comes back one image later, never blocking the current image.
 * Two readback buffers take turns: one maps while the other receives the next copy.
 *
 * The phase advances from one image to the next so the 256 pixels of a square have all spoken in
 * 256 images, in an order that spreads the first of them over the square (`reversedMortonOffset`); a
 * barrier that must converge asks for every pixel at once.
 */
import { joined, type JoinedObject } from '../../../../sdk-core/src/runtime/joined.ts'
import { floorLog2 } from '../../../../math/src/scalar/integers.ts'
import { reversedMortonOffset } from '../../../../math/src/sequence/reversedMorton.ts'
import { PICK_CYCLE } from './pickCycle.ts'
import { createReadbackRing, type ReadbackRing } from '../../gpu/core/readbackRing.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { feedbackBuffers } from './feedbackBuffers.ts'
import { TILE_QUEUE_BYTES, type TileQueueCut } from './queueCut.ts'

/** Phase word: the `FEEDBACK_EVERY` bit asks for every pixel; otherwise the four low bits give the
 *  column and the next four the row of the speaking pixel in each `FEEDBACK_STRIDE` square,
 *  therefore `FEEDBACK_EVERY` phases before the whole square has been heard. `FEEDBACK_MISSING` has
 *  the speaking pixels name what is missing. Above them, from `PICK_SHIFT`, every image carries its
 *  pick turn (`PICK_CYCLE`). */
export const FEEDBACK_STRIDE = 16
export const FEEDBACK_EVERY = FEEDBACK_STRIDE * FEEDBACK_STRIDE
/** The bits of a coordinate inside a `FEEDBACK_STRIDE` square, and their count: the shift of the
 *  phase word's row field. */
export const FEEDBACK_STRIDE_MASK = FEEDBACK_STRIDE - 1
export const FEEDBACK_STRIDE_BITS = floorLog2(FEEDBACK_STRIDE)
/** The side of the square of pixels one speaking pixel stands for under phase word `word`: the
 *  CPU's read of the one stride rule (`FEEDBACK_STRIDE_WGSL`, `requestWgsl.ts`). */
export const feedbackStrideOf = (word: number) => (word & FEEDBACK_EVERY ? 1 : FEEDBACK_STRIDE)
/** The image's speaking pixels name what is missing, as a convergence's do (`feedbackMissing`,
 *  `requestWgsl.ts`), and the others stay silent: the reduction hears them alone, and an atomic for
 *  every pixel of an image is what only a barrier can afford (`../../modules/virtualTextures/reduce.ts`). */
export const FEEDBACK_MISSING = FEEDBACK_EVERY * 2
/** The bit of the phase word that flips from one image to the next, what swaps the rows when every
 *  pixel speaks: the phase's lowest bit, the row's highest in the order `reversedMortonOffset`
 *  spreads them (the word's lowest bit flips once in 128 images). */
export const FEEDBACK_SWAP_SHIFT = 2 * FEEDBACK_STRIDE_BITS - 1
/** First bit above the phase and the `FEEDBACK_EVERY` and `FEEDBACK_MISSING` bits. */
export const PICK_SHIFT = floorLog2(FEEDBACK_MISSING) + 1

/** The tiles an image asked, by feedback rank, each with the pixels that named it: the first
 *  `count` entries of `index` and `weight`. */
export type FeedbackHits = {
  readonly count: number
  readonly index: Uint32Array
  readonly weight: Uint32Array
}

export type WebgpuTileFeedback = JoinedObject & {
  /** The counters, one per rank, the reduction adds to. */
  readonly buffer: GPUBuffer
  /** The list the reduction appends the tiles it counts to, and the gather fills the weights of:
   *  word 0 how many, then `capacity` ranks, then their `capacity` weights. */
  readonly list: GPUBuffer
  /** The most tiles the list holds. */
  readonly capacity: number
  readonly entries: number
  /** Counts `entries` ranks from now on, in new buffers: a page table grew. What came
   *  back, or is coming, counted the ranks before: dropped, never read. */
  grow(entries: number): void
  /** Word the uniform carries: the phase, or "every pixel" during a convergence or on an image
   *  of a still view that hears every pixel (`hearEvery`), whether the speaking pixels name what is
   *  missing, and the pick turn. */
  phaseWord(every: boolean, missing?: boolean): number
  /** Whether this image of a still view hears every pixel (`texturesHearEvery`): said once an
   *  image, before any pass asks its word, so every pass of it and its reduction speak alike. */
  hearEvery(every: boolean): void
  /** Whether an image's feedback is on its way back: copied, not yet read. */
  inFlight(): boolean
  /** Copies the list to a free readback buffer and empties it, in the image; the eviction queues
   *  of `cut` ride behind it, handed to it when they land (`evictSort.ts`). */
  encode(encoder: GPUCommandEncoder, cut?: TileQueueCut): void
  /** Whether a readback buffer is free for `encode`. */
  available(): boolean
  /** The image is submitted: the copy it carried maps; the phase advances, and the pick with a
   *  whole phase round. */
  submitted(): void
  /** The tiles of every copy that came back since the last take, in the order they landed, once:
   *  read before the next take. */
  take(): readonly FeedbackHits[]
  /** The seat rests (the virtual textures module off): the copies that came back and were not taken
   *  let go, and those still on their way heard no more when they land — copied before the rest,
   *  they name what its images asked then (`landFeedback`). */
  rest(): void
  /** Held when every in-flight read has come back. */
  settled(): Promise<void>
  destroy(): void
}

type MutableHits = { count: number; index: Uint32Array; weight: Uint32Array }

/** Each readback buffer's record: the eviction queues it carries behind its list and where they start,
 *  and the seat's rests counted when it was copied (`rested`). */
type Staged = {
  cut: TileQueueCut | undefined
  at: number
  rested: number
}

/**
 * @internal The lists of the copies that came back and were not taken yet, in the order they landed, and those handed at the last take, read until the
 * next: every image is heard. Two copies may land between the same two passes — the GPU answers against the display's frames —; where the
 * later took the earlier's place, the earlier image's pixels went unheard while the pass that took the later counted as a quiet hearing, and a
 * still view, one of its two images that hear every pixel (`hearsEveryPixel`) lost, held without the tiles its pixels named. The records of
 * a generation's `capacity` are reused from one landing to the next: nothing allocated per image.
 *  @internal
 */
export function createHeardLists(capacity: number) {
  type Slot = { read: Uint32Array; hits: MutableHits }
  // The lists landed and heard are written in place, cut to their count: emptied by `length = 0`,
  // each gave its store back and the next write made one, at each image.
  const landed: Slot[] = [],
    handed: Slot[] = [],
    spare: Slot[] = [],
    heard: FeedbackHits[] = []
  let landings = 0
  const freshSlot = (): Slot => {
    const read = new Uint32Array(Math.max(4, 1 + 2 * capacity))
    return {
      read,
      hits: {
        count: 0,
        index: read.subarray(1, 1 + capacity),
        weight: read.subarray(1 + capacity, 1 + 2 * capacity),
      },
    }
  }
  return {
    /** A copy came back: `view` its count, then `capacity` ranks, then their weights. */
    land(view: Uint32Array) {
      const slot = spare.pop() ?? freshSlot()
      const count = Math.min(view[0]!, capacity)
      // Copied word by word: a view of the copy (`subarray`) was made at each landing.
      const { read } = slot
      for (let k = 0; k <= count; k++) read[k] = view[k]!
      for (let k = 1 + capacity; k < 1 + capacity + count; k++) read[k] = view[k]!
      slot.hits.count = count
      landed[landings++] = slot
    },
    /** The lists landed since the last take, in order; those handed then were read and go spare. */
    take(): readonly FeedbackHits[] {
      while (handed.length) spare.push(handed.pop()!)
      for (let k = 0; k < landings; k++) {
        handed.push(landed[k])
        heard[k] = landed[k].hits
      }
      if (heard.length !== landings) heard.length = landings
      landings = 0
      return heard
    },
  }
}

/** What the feedback changes as images pass: the current generation of buffers, the tiles of the
 *  copies that came back in it, the phase and the pick turn, and whether this image encoded its copy. */
type FeedbackState = {
  gen: ReturnType<typeof feedbackBuffers>
  heard: ReturnType<typeof createHeardLists>
  phase: number
  pick: number
  encoded: boolean
  /** The image's still hearing (`hearEvery`). */
  still: boolean
  /** The seat's rests so far (`rest`): a copy made before the last is heard no more. */
  rested: number
}

const createStaged = () => {
  const staged = new WeakMap<GPUBuffer, Staged>()
  return (buffer: GPUBuffer) => {
    let record = staged.get(buffer)
    if (!record) staged.set(buffer, (record = { cut: undefined, at: 0, rested: 0 }))
    return record
  }
}

/** A readback landed: the queues it carried are followed, and the tiles of the current generation
 *  join those that came back (`createHeardLists`), but for a copy made before the seat's last rest. */
function landFeedback(fb: FeedbackState, record: Staged, mapped: ArrayBuffer, generation: number) {
  // A queue names places, never ranks: read whatever the generation.
  if (record.cut) record.cut.read(new Uint32Array(mapped, record.at, TILE_QUEUE_BYTES / 4))
  if (generation !== fb.gen.generation || record.rested !== fb.rested) return
  fb.heard.land(new Uint32Array(mapped, 0, fb.gen.words))
}

/** Copies the list to a free readback buffer and empties it, the queues of `cut` behind it. */
function encodeFeedback(
  fb: FeedbackState,
  ring: ReadbackRing<number>,
  stagedOf: (buffer: GPUBuffer) => Staged,
  encoder: GPUCommandEncoder,
  cut?: TileQueueCut,
) {
  const { gen } = fb
  if (fb.encoded) return
  const target = ring.take(gen.generation, gen.listBytes + (cut ? TILE_QUEUE_BYTES : 0))
  if (!target) return
  encoder.copyBufferToBuffer(gen.list, 0, target, 0, gen.listBytes)
  if (cut) encoder.copyBufferToBuffer(cut.buffer, 0, target, gen.listBytes, TILE_QUEUE_BYTES)
  const record = stagedOf(target)
  record.cut = cut
  record.at = gen.listBytes
  record.rested = fb.rested
  encoder.clearBuffer(gen.list, 0, 4)
  fb.encoded = true
}

/** Counts `ranks` ranks from now on, in new buffers: what came back counted the ranks before. */
function growFeedback(device: GPUDevice, fb: FeedbackState, ranks: number) {
  const next = feedbackBuffers(device, ranks, fb.gen.generation + 1)
  retire(device, fb.gen.buffer)
  retire(device, fb.gen.list)
  fb.gen = next
  fb.encoded = false
  fb.heard = createHeardLists(next.capacity)
}

/** A feedback's state before its first image: its first generation of buffers, nothing come back, the first phase and pick. */
const freshFeedback = (device: GPUDevice, entries: number): FeedbackState => {
  const gen = feedbackBuffers(device, entries, 0)
  return {
    gen,
    heard: createHeardLists(gen.capacity),
    phase: 0,
    pick: 0,
    encoded: false,
    still: false,
    rested: 0,
  }
}

/**
 * One ring of readback buffers serves every generation: each take asks the generation's list size
 * (`createReadbackRing`), a free buffer too small made again at it, and carries its generation —
 * a read of another one counted the ranks before: dropped, never read. A generation grown past
 * leaves its counters and list to the frame-end retire list (`frameRetire.ts`): commands of this
 * image not yet submitted may name them.
 */
export function createWebgpuTileFeedback(device: GPUDevice, entries: number): WebgpuTileFeedback {
  const fb = freshFeedback(device, entries)
  const stagedOf = createStaged()
  const ring = createReadbackRing<number>(
    device,
    {
      label: 'Trillion3D texture feedback readback',
      bytes: fb.gen.listBytes,
      count: 2,
      eager: true,
    },
    (mapped, staging, generation) => landFeedback(fb, stagedOf(staging), mapped, generation),
  )
  return joined({
    get buffer() {
      return fb.gen.buffer
    },
    get list() {
      return fb.gen.list
    },
    get capacity() {
      return fb.gen.capacity
    },
    get entries() {
      return fb.gen.count
    },
    grow: (ranks) => growFeedback(device, fb, ranks),
    phaseWord: (every, missing = false) =>
      (every || fb.still ? FEEDBACK_EVERY : 0) |
      (missing ? FEEDBACK_MISSING : 0) |
      reversedMortonOffset(fb.phase, FEEDBACK_STRIDE) |
      (fb.pick << PICK_SHIFT),
    hearEvery: (every) => void (fb.still = every),
    inFlight: () => ring.held() > 0,
    encode: (encoder, cut) => encodeFeedback(fb, ring, stagedOf, encoder, cut),
    submitted() {
      fb.phase = (fb.phase + 1) % FEEDBACK_EVERY
      if (fb.phase === 0) fb.pick = (fb.pick + 1) % PICK_CYCLE
      if (!fb.encoded) return
      fb.encoded = false
      ring.submitted()
    },
    take: () => fb.heard.take(),
    rest() {
      fb.rested++
      fb.heard.take()
    },
    available: () => ring.available(),
    settled: () => ring.settled(),
    destroy() {
      fb.gen.buffer.destroy()
      fb.gen.list.destroy()
      ring.destroy()
    },
  })
}
