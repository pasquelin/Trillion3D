/**
 * A DESCENT'S REQUESTS, TO THE ENGINE'S ONE REQUEST PATH: a descent besides the camera's writes what it asks in its readout,
 * laid as the camera cut's (`../dag/readoutWords.ts`), and an owner's copy of it goes into a buffer of a readback ring
 * (`../../gpu/core/ownedReadback.ts`). It lands a few frames later, never waited on, read by the cut's own reader
 * (`parseDagOutput`), and the streaming takes it beside the views' readbacks (`./queue.ts`, `queueCuts`, `behind`).
 */
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { nextPow2 } from '../../../../math/src/scalar/integers.ts'
import { ownedReadbacks } from '../../gpu/core/ownedReadback.ts'
import { createSelectionUniforms, type GpuCut } from '../../gpu/core/selection.ts'
import { OUT_COUNT, stagedOutputBytes } from '../dag/layout.ts'
import { copiedWords, countWord, listWords, PEAK_NODES, priorityWord } from '../dag/readoutWords.ts'
import { createDagOutputScratch, parseDagOutput, type DagOutputScratch } from '../dag/uniforms.ts'
import type { ViewReadbacks } from './queueState.ts'
import { copyRanks } from '../cut/adoption/copyRanks.ts'

/** Copies in flight at most: one a frame, each read a few frames late. */
export const REQUESTS_IN_FLIGHT = 3

/** The smallest staging buffer a copy takes, bytes. */
const STAGING_GRAIN = 256

/** The staging buffer a copy of `bytes` takes: the next power of two, `STAGING_GRAIN` at least. The
 *  readout's ranks follow the geometry pages the cut holds, and a view that streams a few finer ones
 *  — a capture's larger image among them — adds a few ranks: the ring's buffers take them, none is
 *  made again for each, and the ring holds the same buffers before and after. A copy lands read over
 *  its own words alone, whatever its buffer's size (`landCopy`). */
export const stagingBytes = (bytes: number) => Math.max(STAGING_GRAIN, nextPow2(bytes))

/** The uniforms of the readbacks a descent hands the streaming: a block no one writes. */
const NO_UNIFORMS = createSelectionUniforms()

/** Where a landed readout of some ranks holds its lists (`parseDagOutput`'s `at`), written for each landing. */
type ListsAt = { drawn: number; priorities: number; counts: number; requestsOnly: boolean }

/** The cut a landed copy of a readout of `listCap` ranks stands for, read into `scratch` with the lists' places written
 *  into `at`: a new cut at each landing — the streaming tells a fresh readback by its cuts' identity (`freshCuts`,
 *  `./queueState.ts`) —, its lists those of the owner's two scratches the cut it replaces does not hold, so no list is
 *  made and the last cut taken keeps its lists until the landing after next. The streaming reads its result's requests
 *  alone, within the update that takes it (`queueCuts`, `take`): the uniforms are the blank block of a view that drew no
 *  image, and the revision the oldest, as a cut that holds none. */
function landedCut(
  mapped: ArrayBuffer,
  words: Uint32Array,
  listCap: number,
  scratch: DagOutputScratch,
  at: ListsAt,
): GpuCut {
  at.priorities = priorityWord(listCap)
  at.counts = countWord(listCap)
  const parsed = parseDagOutput(mapped, 0, stagedOutputBytes(listCap), at, scratch, words)
  return {
    uniforms: NO_UNIFORMS,
    worldRevision: 0,
    result: parsed,
  }
}

/** What a copy is tagged with: the ranks of its readout, the image it was taken at, the ranks it names (`Landed.ranks`), and
 *  the numbers its owner marked it with (`encode`'s `marks`, what the descent drew for), copied into the tag's own list: the
 *  owner writes its list again for the next. */
type Copy = { listCap: number; frame: number; ranks: number; readonly marks: number[] }

/** A copy's tag before any copy wrote it. */
const blankCopy = (): Copy => ({ listCap: 0, frame: 0, ranks: 0, marks: [] })

/** What a copy carries with no marks: shared, none made. */
const NO_MARKS: readonly number[] = []

/** What an owner's descent has brought back: the cut it asks for now, with the image of its copy, and the most nodes it asked past its
 *  budget where it writes them (`PEAK_NODES`), with the mark its owner last followed. */
type Landed = {
  cut?: GpuCut
  at: number
  /** The compactions of the session's ranks the owner heard (`forget`): a copy taken before the last names the packed ranks
   *  before it, and lands as no cut. */
  ranks: number
  peak: number
  followed: number
  /** The rise of that mark `peakRise` hands, written at each rise. */
  rise: { from: number; to: number }
  /** The two scratches the landings are read into, in turn, and the one the next takes. */
  scratches: readonly [DagOutputScratch, DagOutputScratch]
  turn: number
  /** Where the landings' lists lie, written at each landing (`landedCut`). */
  lists: ListsAt
  /** The views' readbacks with the owner's cut behind them, written in place (`behind`). */
  readbacks: { cuts: GpuCut[]; first: GpuCut | null }
  /** The tag of the copy in each staging buffer of the ring, and the one the next copy is written into, held by no buffer:
   *  a copy in flight keeps its own until it lands, the ring holding up to `REQUESTS_IN_FLIGHT` of them (`take`). */
  copies: WeakMap<GPUBuffer, Copy>
  spare: Copy
  /** The marks of the copies that asked anything, in the order they landed, not yet taken (`takeAsked`): one list, kept. */
  asked: number[]
}

/** What an owner's descent holds before anything landed. */
const landedNone = (): Landed => ({
  at: 0,
  ranks: 0,
  peak: 0,
  followed: 0,
  rise: { from: 0, to: 0 },
  scratches: [createDagOutputScratch(), createDagOutputScratch()] as const,
  turn: 0,
  lists: { drawn: 0, priorities: 0, counts: 0, requestsOnly: true },
  readbacks: { cuts: [], first: null },
  copies: new WeakMap(),
  spare: blankCopy(),
  asked: [],
})

/** The tag of the copy into `staging`, `copy`, held as that buffer's: the tag it held before, which no copy in flight
 *  holds any more, is the next copy's to write (`Landed.spare`). A buffer the ring made anew brings a tag of its own. */
function heldCopy(own: Landed, staging: GPUBuffer, copy: Copy) {
  own.spare = own.copies.get(staging) ?? blankCopy()
  own.copies.set(staging, copy)
}

/** Reads `own`'s copy landed in `mapped`, tagged `copy`: its peak raises the owner's mark, its marks are handed back if it
 *  asked anything (`takeAsked`), and its cut becomes the one the owner asks for, unless with `holdImages` it asks nothing, or
 *  it was taken before a compaction of the session's ranks. */
function landCopy(own: Landed, mapped: ArrayBuffer, copy: Copy, holdImages: number) {
  const { listCap } = copy
  // One view of the words the copy holds, for its reads and the parse: its peak and its count lie
  // within them (`copiedWords`), so they read as over the whole buffer.
  const words = new Uint32Array(mapped, 0, copiedWords(listCap))
  own.peak = Math.max(own.peak, words[listWords(listCap) + PEAK_NODES] ?? 0)
  const asked = !!words[OUT_COUNT]
  if (asked) appendAll(own.asked, copy.marks)
  if ((holdImages && !asked) || copy.ranks !== own.ranks) return
  own.cut = landedCut(mapped, words, listCap, own.scratches[own.turn], own.lists)
  own.turn ^= 1
  own.at = copy.frame
}

/** The rise of `own`'s mark since its owner last followed it, and the mark before, written into its one record (`rise`);
 *  none where it did not rise. */
function peakRiseOf(own: Landed | undefined) {
  if (!own || own.peak <= own.followed) return undefined
  const { rise } = own
  rise.from = own.followed
  rise.to = own.followed = own.peak
  return rise
}

/** Each mark of `own`'s copies that asked anything since the last call, once, in the order they landed. */
function takeAskedOf(own: Landed | undefined, visit: (mark: number) => void) {
  if (!own) return
  const { asked } = own
  for (let at = 0; at < asked.length; at++) visit(asked[at]!)
  asked.length = 0
}

/** `own`'s cut and the copies on their way let go, taken before a compaction of the session's ranks: they name the packed
 *  ranks before (`../../placement/ranks/rankMap.ts`), and the owner asks for nothing until its next copy lands. */
function forgetLanded(own: Landed | undefined) {
  if (!own) return
  own.cut = undefined
  own.ranks++
}

/** The cut `own` asks for at image `frame`: with `holdImages`, its last that asked anything, that many images at most. */
const landedOf = (own: Landed | undefined, frame: number, holdImages: number) =>
  own?.cut && (!holdImages || frame - own.at <= holdImages) ? own.cut : undefined

/** `handed` with `cut` behind it, written into `own`'s list: no update makes one. */
function readbacksBehind(own: Landed, handed: ViewReadbacks, cut: GpuCut): ViewReadbacks {
  const { readbacks } = own
  copyRanks(readbacks.cuts, handed.cuts)
  readbacks.cuts.push(cut)
  readbacks.first = handed.first
  return readbacks
}

/**
 * The ways back of a kind of descent, one an owner, their buffers under `label`. A descent that runs each image gives its
 * last copy. One that runs now and then gives, with `holdImages`, its last copy that asked anything, for that many images at
 * most: a copy that asks nothing changes no readback, and no page stays held for a descent that is over. A copy its owner
 * marks (`encode`'s `marks`: what the descent drew for) hands its marks back once it asked anything (`takeAsked`).
 */
export function descentRequests(label: string, holdImages = 0) {
  const rings = ownedReadbacks<Landed, Copy>(
    { label, bytes: 4, count: REQUESTS_IN_FLIGHT },
    landedNone,
    (own, mapped, copy) => landCopy(own, mapped, copy, holdImages),
  )
  return {
    /** The copy of the owner's readout `out` of `listCap` ranks at image `frame`, marked `marks`, on `device`: another device, a new
     *  ring. A copy the ring has no room for is never read: what it asked is not known, and its marks count as those of one that asked. */
    encode(
      owner: object,
      device: GPUDevice,
      encoder: GPUCommandEncoder,
      out: GPUBuffer,
      listCap: number,
      frame = 0,
      marks: readonly number[] = NO_MARKS,
    ) {
      const bytes = stagedOutputBytes(listCap)
      const own = rings.on(device, owner),
        copy = own.spare
      copy.listCap = listCap
      copy.frame = frame
      copy.ranks = own.ranks
      const staging = own.ring.take(copy, stagingBytes(bytes))
      if (!staging) return void appendAll(own.asked, marks)
      copyRanks(copy.marks, marks)
      heldCopy(own, staging, copy)
      encoder.copyBufferToBuffer(out, 0, staging, 0, bytes)
    },
    /** Each mark of the owner's copies that asked anything since the last call (`takeAskedOf`). */
    takeAsked: (owner: object, visit: (mark: number) => void) =>
      takeAskedOf(rings.peek(owner), visit),
    /** After the frame's submit: the copy maps. */
    submitted: rings.submitted,
    /** The image's encoder is never submitted: what it was to copy is read never. */
    dropped: (owner: object) => void rings.dropped(owner),
    /** Whether a copy of the owner's is on its way. */
    flying: (owner: object) => (rings.peek(owner)?.ring.held() ?? 0) > 0,
    release: (owner: object) => void rings.dispose(owner),
    /** The most nodes the owner's descent asked past its budget. */
    peakNodes: (owner: object) => rings.peek(owner)?.peak ?? 0,
    /** That mark where it rose since the last call, and the mark before: the owner's one record, written at each rise and
     *  read by the caller at once (`followPeak`). */
    peakRise: (owner: object) => peakRiseOf(rings.peek(owner)),
    /** The owner's cut and the copies on their way let go (`forgetLanded`). */
    forget: (owner: object) => forgetLanded(rings.peek(owner)),
    /** The cut the owner asks for at image `frame`, as the streaming reads a cut's. */
    landed: (owner: object, frame = 0) => landedOf(rings.peek(owner), frame, holdImages),
    /** The views' readbacks `handed` with the cut the owner asks for at image `frame` behind them, written into the list the
     *  owner holds: the streaming compares the cuts of a list, never the list (`freshCuts`, `./queueState.ts`), and reads them within
     *  the update. */
    behind(owner: object, handed: ViewReadbacks, frame = 0): ViewReadbacks {
      const own = rings.peek(owner),
        cut = landedOf(own, frame, holdImages)
      return own && cut ? readbacksBehind(own, handed, cut) : handed
    },
  }
}
