/**
 * A DESCENT'S REQUESTS, TO THE ENGINE'S ONE REQUEST PATH: a descent besides the camera's writes what it asks in its readout,
 * laid as the camera cut's (`../dag/readoutWords.ts`), and an owner's copy of it goes into a buffer of a readback ring
 * (`../../gpu/core/ownedReadback.ts`). It lands a few frames later, never waited on, read by the cut's own reader
 * (`parseDagOutput`), and the streaming takes it beside the views' readbacks (`./queue.ts`, `queueCuts`, `behind`).
 */
import { ownedReadbacks } from '../../gpu/core/ownedReadback.ts'
import { createSelectionUniforms, type GpuCut } from '../../gpu/core/selection.ts'
import { OUT_COUNT, stagedOutputBytes } from '../dag/layout.ts'
import { countWord, listWords, PEAK_NODES, priorityWord } from '../dag/readoutWords.ts'
import { createDagOutputScratch, parseDagOutput, type DagOutputScratch } from '../dag/uniforms.ts'
import type { ViewReadbacks } from './queueState.ts'
import { copyRanks } from '../cut/adoption/copyRanks.ts'

/** Copies in flight at most: one a frame, each read a few frames late. */
export const REQUESTS_IN_FLIGHT = 3

/** The uniforms of the readbacks a descent hands the streaming: a block no one writes. */
const NO_UNIFORMS = createSelectionUniforms()

/** The cut a landed copy of a readout of `listCap` ranks stands for, read into `scratch`: a new cut at each landing, its
 *  lists those of the owner's two scratches the cut it replaces does not hold, so no list is made and the last cut taken
 *  keeps its lists until the landing after next. The streaming reads its result's requests alone, within the update that
 *  takes it (`queueCuts`, `take`): the uniforms are the blank block of a view that drew no image, and the revision the
 *  oldest, as a cut that holds none. */
function landedCut(mapped: ArrayBuffer, listCap: number, scratch: DagOutputScratch): GpuCut {
  const at = {
    drawn: 0,
    priorities: priorityWord(listCap),
    counts: countWord(listCap),
    requestsOnly: true,
  }
  const parsed = parseDagOutput(mapped, 0, stagedOutputBytes(listCap), at, scratch)
  return {
    uniforms: NO_UNIFORMS,
    worldRevision: 0,
    result: parsed,
  }
}

/** What an owner's descent has brought back: the cut it asks for now, with the image of its copy, and the most nodes it asked past its
 *  budget where it writes them (`PEAK_NODES`), with the mark its owner last followed. */
type Landed = {
  cut?: GpuCut
  at: number
  peak: number
  followed: number
  /** The two scratches the landings are read into, in turn, and the one the next takes. */
  scratches: readonly [DagOutputScratch, DagOutputScratch]
  turn: number
  /** The views' readbacks with the owner's cut behind them, written in place (`behind`). */
  readbacks: { cuts: GpuCut[]; first: GpuCut | null }
}

/** What a copy is tagged with: the ranks of its readout and the image it was taken at. */
type Copy = { readonly listCap: number; readonly frame: number }

/** What an owner's descent holds before anything landed. */
const landedNone = (): Landed => ({
  at: 0,
  peak: 0,
  followed: 0,
  scratches: [createDagOutputScratch(), createDagOutputScratch()] as const,
  turn: 0,
  readbacks: { cuts: [], first: null },
})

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
 * most: a copy that asks nothing changes no readback, and no page stays held for a descent that is over.
 */
export function descentRequests(label: string, holdImages = 0) {
  const rings = ownedReadbacks<Landed, Copy>(
    { label, bytes: 4, count: REQUESTS_IN_FLIGHT },
    landedNone,
    (own, mapped, { listCap, frame }) => {
      own.peak = Math.max(own.peak, new Uint32Array(mapped)[listWords(listCap) + PEAK_NODES] ?? 0)
      if (holdImages && !new Uint32Array(mapped, 0, 1)[OUT_COUNT]) return
      own.cut = landedCut(mapped, listCap, own.scratches[own.turn])
      own.turn ^= 1
      own.at = frame
    },
  )
  return {
    /** The copy of the owner's readout `out` of `listCap` ranks at image `frame`, on `device`: another device, a new ring. */
    encode(
      owner: object,
      device: GPUDevice,
      encoder: GPUCommandEncoder,
      out: GPUBuffer,
      listCap: number,
      frame = 0,
    ) {
      const bytes = stagedOutputBytes(listCap)
      const staging = rings.on(device, owner).ring.take({ listCap, frame }, bytes)
      if (staging) encoder.copyBufferToBuffer(out, 0, staging, 0, bytes)
    },
    /** After the frame's submit: the copy maps. */
    submitted: rings.submitted,
    /** The image's encoder is never submitted: what it was to copy is read never. */
    dropped: (owner: object) => void rings.dropped(owner),
    /** Whether a copy of the owner's is on its way. */
    flying: (owner: object) => (rings.peek(owner)?.ring.held() ?? 0) > 0,
    release: (owner: object) => void rings.dispose(owner),
    /** The most nodes the owner's descent asked past its budget. */
    peakNodes: (owner: object) => rings.peek(owner)?.peak ?? 0,
    /** That mark where it rose since the last call, and the mark before. */
    peakRise(owner: object) {
      const own = rings.peek(owner)
      if (!own || own.peak <= own.followed) return undefined
      const from = own.followed
      own.followed = own.peak
      return { from, to: own.peak }
    },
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
