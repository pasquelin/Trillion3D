/**
 * THE CARDS' REQUESTS, TO THE ENGINE'S ONE REQUEST PATH (`../../../geometry/residency/descentRequests.ts`):
 * the capture's descent asks for what a page's view lacks (`cardDescentWgsl.ts`), and the readout is
 * copied at the end of the descent. A page drawn before its finer clusters land is drawn from their
 * parents. A copy is marked with the pages the capture drew, and a copy that asked hands them back (`takeCardAsks`): once
 * what landed settles, those pages alone are drawn again (`../pageReads.ts`), and the frame is held for none before they
 * are (`cardsOwed`, `../closeImage.ts`).
 * Without these, a building no other view looks at, seen only in a reflection, stays coarse.
 * The last copy that asked anything stands, in the category of what gives way to the views (`cardPriority`).
 * Kept by the runtime's `run`, the one object the frame's path and the streaming's share
 * (`createWebgpuPagesRuntime` spreads the runtime it hands on).
 */
import { stagedOutputBytes } from '../../../geometry/dag/layout.ts'
import { descentRequests, REQUESTS_IN_FLIGHT } from '../../../geometry/residency/descentRequests.ts'
import type { ViewReadbacks } from '../../../geometry/residency/queueState.ts'
import { cardRowCountDropped, cardRowCountSubmitted } from './cardRowCount.ts'

/** The ranks of the capture's readout at most: a capture asks for what it lacks, and what is cut asks again at the page's next capture. */
const CARD_REQUEST_RANKS = 1 << 12
/** The ranks of the readout of a capture over a cut of `listCap` ranks. */
export const cardRequestRanks = (listCap: number) => Math.min(listCap, CARD_REQUEST_RANKS)
/** The bytes of the readout at its largest and of the copies of it in flight. */
export const CARD_REQUEST_BYTES = stagedOutputBytes(CARD_REQUEST_RANKS) * (1 + REQUESTS_IN_FLIGHT)

/** The images a copy that asked stands for at most: time for its pages to start, the camera's first. */
const ASKED_IMAGES = 60

/** A run's image, what a copy's age is counted in. */
type Run = { readonly frame: number }

const requests = descentRequests('card capture requests', ASKED_IMAGES)

/** The copy of the descent's readout `out` of `listCap` ranks, for the runtime's `run`, over a capture of the cache's pages `pages`:
 *  copied with it, the caller's list is its own to write again. */
export const encodeCardRequests = (
  run: Run,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  out: GPUBuffer,
  listCap: number,
  pages: readonly number[],
) => requests.encode(run, device, encoder, out, listCap, run.frame, pages)

/** Each page whose capture asked the streaming for clusters it lacked, since the last call, once, in the order the copies landed:
 *  it was drawn from the parents of what it lacks (`../pageReads.ts`). */
export const takeCardAsks = (run: Run, visit: (page: number) => void) =>
  requests.takeAsked(run, visit)

/** After the frame's submit: what the capture copied maps. */
export function cardCaptureSubmitted(run: Run) {
  requests.submitted(run)
  cardRowCountSubmitted(run)
}

/** The image's encoder is never submitted: what the capture was to copy is read never. */
export function cardCaptureDropped(run: Run) {
  requests.dropped(run)
  cardRowCountDropped(run)
}

export const releaseCardRequests = (run: Run) => requests.release(run)

/** Whether the cards ask the streaming for anything, or a copy that may is on its way: what they draw is about to change. */
export const cardsAsking = (run: Run) => requests.flying(run) || !!requests.landed(run, run.frame)

/** What the cards asked, landed or on its way, let go at a compaction of the session's ranks: it names the packed ranks
 *  before (`descentRequests`, `forget`). */
export const forgetCardRequests = (run: Run) => requests.forget(run)

/** The views' readbacks `handed` with what the cards last asked behind them. */
export const cardRequestCuts = (run: Run, handed: ViewReadbacks): ViewReadbacks =>
  requests.behind(run, handed, run.frame)
