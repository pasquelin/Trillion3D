/**
 * A DESCENT'S REQUESTS, TO THE ENGINE'S ONE REQUEST PATH: a descent besides the camera's writes what it asks in its readout,
 * laid as the camera cut's (`../dag/readoutWords.ts`), and an owner's copy of it goes into a buffer of a readback ring
 * (`../../gpu/core/ownedReadback.ts`). It lands a few frames later, never waited on, read by the cut's own reader
 * (`parseDagOutput`), and the streaming takes it beside the views' readbacks (`./queue.ts`, `queueCuts`, `withRequests`).
 */
import { ownedReadbacks } from '../../gpu/core/ownedReadback.ts'
import { createSelectionUniforms, type GpuCut } from '../../gpu/core/selection.ts'
import { OUT_COUNT, stagedOutputBytes } from '../dag/layout.ts'
import { countWord, listWords, PEAK_NODES, priorityWord } from '../dag/readoutWords.ts'
import { parseDagOutput } from '../dag/uniforms.ts'
import type { ViewReadbacks } from './queueState.ts'

/** Copies in flight at most: one a frame, each read a few frames late. */
export const REQUESTS_IN_FLIGHT = 3

/** The uniforms of the readbacks a descent hands the streaming: a block no one writes. */
const NO_UNIFORMS = createSelectionUniforms()

/** The cut a landed copy of a readout of `listCap` ranks stands for. The reader's scratch is its own here: a new object at
 *  each landing, and arrays no later landing writes. The streaming reads its result's requests alone (`queueCuts`, `take`):
 *  the uniforms are the blank block of a view that drew no image, and the revision the oldest, as a cut that holds none. */
function landedCut(mapped: ArrayBuffer, listCap: number): GpuCut {
  const parsed = parseDagOutput(mapped, 0, stagedOutputBytes(listCap), {
    drawn: 0,
    priorities: priorityWord(listCap),
    counts: countWord(listCap),
    requestsOnly: true,
  })
  return {
    uniforms: NO_UNIFORMS,
    worldRevision: 0,
    result: parsed,
  }
}

/** What an owner's descent has brought back: the cut it asks for now, with the image of its copy, and the most nodes it asked past its
 *  budget where it writes them (`PEAK_NODES`), with the mark its owner last followed; the marks of the copies that asked, not yet taken. */
type Landed<M> = { cut?: GpuCut; at: number; peak: number; followed: number; asked: M[] }

/** What a copy is tagged with: the ranks of its readout, the image it was taken at and what its owner marked it with. */
type Copy<M> = { readonly listCap: number; readonly frame: number; readonly mark?: M }

/** Lands a copy that came back, `mapped`, in its owner's state `own`: the peak, its mark if it asked anything, and the cut it asks —
 *  with `holdImages`, only one that asked. */
function landCopy<M>(
  own: Landed<M>,
  mapped: ArrayBuffer,
  { listCap, frame, mark }: Copy<M>,
  holdImages: number,
) {
  own.peak = Math.max(own.peak, new Uint32Array(mapped)[listWords(listCap) + PEAK_NODES] ?? 0)
  const asked = !!new Uint32Array(mapped, 0, 1)[OUT_COUNT]
  if (asked && mark !== undefined) own.asked.push(mark)
  if (holdImages && !asked) return
  own.cut = landedCut(mapped, listCap)
  own.at = frame
}

/**
 * The ways back of a kind of descent, one an owner, their buffers under `label`. A descent that runs each image gives its
 * last copy. One that runs now and then gives, with `holdImages`, its last copy that asked anything, for that many images at
 * most: a copy that asks nothing changes no readback, and no page stays held for a descent that is over. A copy its owner
 * marks (`encode`'s `mark`: what the descent drew for) hands its mark back once it asked anything (`takeAsked`).
 */
export function descentRequests<M = never>(label: string, holdImages = 0) {
  const rings = ownedReadbacks<Landed<M>, Copy<M>>(
    { label, bytes: 4, count: REQUESTS_IN_FLIGHT },
    () => ({ at: 0, peak: 0, followed: 0, asked: [] }),
    (own, mapped, copy) => landCopy(own, mapped, copy, holdImages),
  )
  return {
    /** The copy of the owner's readout `out` of `listCap` ranks at image `frame`, marked `mark`, on `device`: another device, a new ring.
     *  A marked copy the ring has no room for is never read: what it asked is not known, and its mark counts as one that asked. */
    encode(
      owner: object,
      device: GPUDevice,
      encoder: GPUCommandEncoder,
      out: GPUBuffer,
      listCap: number,
      frame = 0,
      mark?: M,
    ) {
      const bytes = stagedOutputBytes(listCap)
      const own = rings.on(device, owner)
      const staging = own.ring.take({ listCap, frame, mark }, bytes)
      if (staging) encoder.copyBufferToBuffer(out, 0, staging, 0, bytes)
      else if (mark !== undefined) own.asked.push(mark)
    },
    /** Each mark of the owner's copies that asked anything since the last call, once, in the order they landed. */
    takeAsked(owner: object, visit: (mark: M) => void) {
      const own = rings.peek(owner)
      if (!own) return
      for (const mark of own.asked) visit(mark)
      own.asked.length = 0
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
    landed(owner: object, frame = 0) {
      const own = rings.peek(owner)
      return own?.cut && (!holdImages || frame - own.at <= holdImages) ? own.cut : undefined
    },
  }
}

/** The views' readbacks `handed` with a descent's cut behind them. The streaming compares the cuts of a list, never the list
 *  (`freshCuts`, `./queue.ts`): a list made anew each update with the same cuts asks it nothing new. */
export const withRequests = (handed: ViewReadbacks, cut: GpuCut | undefined): ViewReadbacks =>
  cut ? { cuts: [...handed.cuts, cut], first: handed.first } : handed
