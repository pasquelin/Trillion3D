/**
 * THE CARDS' REQUESTS, TO THE ENGINE'S ONE REQUEST PATH (`../../../geometry/residency/descentRequests.ts`):
 * the capture's descent asks for what a page's view lacks (`cardDescentWgsl.ts`), and the readout is
 * copied at the end of the descent. A page drawn before its finer clusters land is drawn from their
 * parents; the refresh of the pages (`surfaceCacheCardCaptureRefreshFraction`) draws it again once they
 * are there. Without these, a building no other view looks at, seen only in a reflection, stays coarse.
 * The last copy that asked anything stands, ranked below the shadows' (`cardPriority`), until another
 * replaces it or it has stood `ASKED_IMAGES`: no page stays held for a capture that is over.
 * Kept by the runtime's `run`, the one object the frame's path and the streaming's share
 * (`createWebgpuPagesRuntime` spreads the runtime it hands on).
 */
import {
  createDescentRequests,
  createRequestMerge,
  REQUESTS_IN_FLIGHT,
  type DescentRequests,
} from '../../../geometry/residency/descentRequests.ts'
import { copiedWords } from '../../../geometry/dag/readoutWords.ts'
import type { ViewReadbacks } from '../../../geometry/residency/queueState.ts'
import type { GpuCut } from '../../../gpu/core/selection.ts'

const LABEL = 'card capture requests'

/** The ranks of the capture's readout at most: a capture asks for what it lacks, a few leaves a page, and what is cut asks again at the page's next capture. */
const CARD_REQUEST_RANKS = 1 << 14
/** The ranks of the readout of a capture over a cut of `listCap` ranks. */
export const cardRequestRanks = (listCap: number) => Math.min(listCap, CARD_REQUEST_RANKS)
/** The bytes of the readout at its largest and of the copies of it in flight. */
export const CARD_REQUEST_BYTES = 4 * copiedWords(CARD_REQUEST_RANKS) * (1 + REQUESTS_IN_FLIGHT)

/** The images a copy that asked stands for at most: time for its pages to start, the camera's first. */
const ASKED_IMAGES = 60

/** A run's image, what a copy's age is counted in. */
type Run = { readonly frame: number }

/** A run's way back; the last copy read, and the last that asked anything with the image it was read at. */
type Held = {
  readonly requests: DescentRequests
  seen?: GpuCut
  asked?: GpuCut
  askedAt: number
}

const held = new WeakMap<object, Held>()

/** The copy of the descent's readout `out` of `listCap` ranks, for the runtime's `run`. */
export function encodeCardRequests(
  run: Run,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  out: GPUBuffer,
  listCap: number,
) {
  let own = held.get(run)
  if (own?.requests.device !== device) {
    own?.requests.destroy()
    own = { requests: createDescentRequests(device, LABEL), askedAt: 0 }
    held.set(run, own)
  }
  own.requests.encode(encoder, out, listCap)
}

/** After the frame's submit: the copy maps. */
export const cardRequestsSubmitted = (run: Run) => void held.get(run)?.requests.submitted()

export function releaseCardRequests(run: Run) {
  held.get(run)?.requests.destroy()
  held.delete(run)
}

const merge = createRequestMerge()
/** The views' readbacks `handed` with what the cards last asked behind them: a copy that asks nothing changes no readback. */
export function cardRequestCuts(run: Run, handed: ViewReadbacks): ViewReadbacks {
  const own = held.get(run)
  if (!own) return handed
  const landed = own.requests.landed
  if (landed !== own.seen) {
    own.seen = landed
    if (landed?.result.requests.pages.length) {
      own.asked = landed
      own.askedAt = run.frame
    }
  }
  if (own.asked && run.frame - own.askedAt > ASKED_IMAGES) own.asked = undefined
  return merge(run, handed, own.asked)
}
