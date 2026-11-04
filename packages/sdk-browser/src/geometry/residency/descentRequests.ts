/**
 * A DESCENT'S REQUESTS, TO THE ENGINE'S ONE REQUEST PATH: a descent besides the camera's asks for each
 * leaf a view keeps in its readout, laid as the camera cut's (`../dag/readoutWords.ts`). A copy of the
 * readout goes into a buffer of a readback ring (`../../gpu/core/readbackRing.ts`); it lands a few
 * frames later, never waited on, read by the cut's own reader (`parseDagOutput`), and the streaming
 * takes it beside the views' readbacks (`./queue.ts`, `queueCuts`).
 */
import { createReadbackRing, type ReadbackRing } from '../../gpu/core/readbackRing.ts'
import { createSelectionUniforms, type GpuCut } from '../../gpu/core/selection.ts'
import { copiedWords, countWord, priorityWord } from '../dag/readoutWords.ts'
import { parseDagOutput } from '../dag/uniforms.ts'
import type { ViewReadbacks } from './queueState.ts'

/** Copies in flight at most: one a frame, each read a few frames late. */
export const REQUESTS_IN_FLIGHT = 3

/** The uniforms of the readbacks a descent hands the streaming: a block no one writes. */
const NO_UNIFORMS = createSelectionUniforms()

/** A descent's way back to the streaming, on one device. */
export interface DescentRequests {
  readonly device: GPUDevice
  /** The last copy that landed, as the streaming reads a cut's. */
  readonly landed: GpuCut | undefined
  /** The copy of the descent's readout `out` of `listCap` ranks into a buffer of the ring. */
  encode(encoder: GPUCommandEncoder, out: GPUBuffer, listCap: number): void
  /** After the frame's submit: the copy maps. */
  submitted(): void
  destroy(): void
}

/** The cut a landed copy of a readout of `listCap` ranks stands for, none where it holds no readout. */
function landedCut(mapped: ArrayBuffer, listCap: number): GpuCut | undefined {
  const parsed = parseDagOutput(mapped, 0, Math.min(mapped.byteLength, 4 * copiedWords(listCap)), {
    drawn: 0,
    priorities: priorityWord(listCap),
    counts: countWord(listCap),
  })
  if (!parsed) return undefined
  // A new object at each landing: the streaming reads a readback again when it is another.
  // The streaming reads its result's requests alone (`queueCuts`, `take`): the uniforms are the
  // blank block of a view that drew no image, and the revision the oldest, as a cut that holds none.
  return {
    uniforms: NO_UNIFORMS,
    worldRevision: 0,
    result: {
      ...parsed,
      requests: {
        pages: parsed.requests.pages.slice(),
        counts: parsed.requests.counts.slice(),
        priorities: parsed.requests.priorities.slice(),
      },
      pageIds: [],
    },
  }
}

/** The way back of a descent on `device`, its buffers under `label`. */
export function createDescentRequests(device: GPUDevice, label: string): DescentRequests {
  let ring: ReadbackRing<number> | undefined
  let landed: GpuCut | undefined
  return {
    device,
    get landed() {
      return landed
    },
    encode(encoder, out, listCap) {
      const bytes = 4 * copiedWords(listCap)
      ring ??= createReadbackRing<number>(
        device,
        { label, bytes, count: REQUESTS_IN_FLIGHT },
        (mapped, _, ranks) => {
          landed = landedCut(mapped, ranks ?? listCap) ?? landed
        },
      )
      const staging = ring.take(listCap, bytes)
      if (staging) encoder.copyBufferToBuffer(out, 0, staging, 0, bytes)
    },
    submitted: () => ring?.submitted(),
    destroy: () => ring?.destroy(),
  }
}

/**
 * The views' readbacks with a descent's last requests behind them: one object made again only when
 * what it holds changed — the handed list is rewritten in place —, as the streaming reads a readback
 * again when it is another. One merge for each kind of descent, its answers kept by `key`, a session.
 */
export function createRequestMerge() {
  const merged = new WeakMap<object, ViewReadbacks>()
  return (key: object, handed: ViewReadbacks, landed: GpuCut | undefined): ViewReadbacks => {
    if (!landed) return handed
    const held = merged.get(key)
    const same =
      held?.first === handed.first &&
      held.cuts.length === handed.cuts.length + 1 &&
      held.cuts[handed.cuts.length] === landed &&
      handed.cuts.every((cut, at) => cut === held.cuts[at])
    if (same) return held!
    const made = { cuts: [...handed.cuts, landed], first: handed.first }
    merged.set(key, made)
    return made
  }
}
