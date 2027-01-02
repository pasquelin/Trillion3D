/**
 * THE SHADOW VIEWS' REQUESTS, TO THE ENGINE'S ONE REQUEST PATH (`../../../../geometry/residency/descentRequests.ts`):
 * the descent asks for each leaf a view keeps (`traversalWgsl.ts`, `requestPage`) in its readout. The frame
 * copies the requests behind its descent, in the same encoder and at the list size the descent wrote
 * with (`renderPass.ts`), and the streaming takes them
 * beside the views' readbacks (`pagedShadowMapRequestCuts`): every streaming page a shadow view needs is
 * asked, at the priority its category gives it, below the camera's.
 */
import { descentRequests } from '../../../../geometry/residency/descentRequests.ts'
import type { ViewReadbacks } from '../../../../geometry/residency/queueState.ts'
import type { PagedShadowResources } from '../resources.ts'
import type { CutListCaps } from '../../../../geometry/dag/lists/cutListCaps.ts'
import {
  createListFeedback,
  type ListFeedback,
  type ListOverflow,
  type ListPeaks,
} from '../../../../geometry/dag/lists/listFeedback.ts'

const requests = descentRequests('pagedShadow.descent.requests readback')
/** The set each session's shadows draw with, by the session's `run`: what the streaming reads their
 *  requests from. */
const sets = new WeakMap<object, PagedShadowResources>()

/** The copy of the descent's readout `out` of `listCap` ranks into a buffer of the ring of `res`. */
export function encodePagedShadowDescentRequests(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  res: PagedShadowResources,
  out: GPUBuffer,
  listCap: number,
) {
  requests.encode(res, device, encoder, out, listCap)
}

/** After the frame's submit: the copy maps. */
export function pagedShadowDescentRequestsSubmitted(res: PagedShadowResources | undefined) {
  if (res) requests.submitted(res)
}

export const releasePagedShadowDescentRequests = (res: PagedShadowResources) =>
  requests.release(res)

/** The most nodes the descent of `res` asked past its budget, a few frames late: what its next budget holds. */
export const pagedShadowDescentPeakNodes = (res: PagedShadowResources) => requests.peakNodes(res)

/** The overflows of each set's descent said, as the cut's lists' are (`createListFeedback`). */
const feedbacks = new WeakMap<PagedShadowResources, ListFeedback>()

/** The descent of `res` asked more nodes past its budget than it had: what it dropped is missing from
 *  the pages it drew, kept as cached. They are drawn again (`redraw`) where the budget now grows to
 *  hold it, within the cut's caps `caps`; a mark past the cap is said as the cut's lists say theirs
 *  (`say`). */
export function followPagedShadowDescentPeak(
  res: PagedShadowResources,
  caps: CutListCaps,
  redraw: () => void,
  say: (overflow: ListOverflow) => void,
) {
  let feedback = feedbacks.get(res)
  if (!feedback) feedbacks.set(res, (feedback = createListFeedback(say)))
  followPeak(requests.peakRise(res), caps, redraw, feedback)
}

/** The peaks a rise hands the feedback (`followPeak`): its nodes written at each rise, which the
 *  feedback reads at once; the descent asks no candidate nor visible cluster of the cut's lists. */
const risenPeaks: ListPeaks = { nodes: 0, candidates: 0, visible: 0 }

/** @internal The rise of a descent's mark of nodes past its budget, `from` the mark before, `to` the
 *  mark now (none: it did not rise), followed against the caps `caps`: its pages drawn again where
 *  the budget grows past twice the mark before — a mark that budget holds came from images drawn
 *  before it, which the rise to it drew again —, its overflow noted on `feedback`. */
export function followPeak(
  risen: { from: number; to: number } | undefined,
  caps: CutListCaps,
  redraw: () => void,
  feedback: ListFeedback,
) {
  if (!risen) return
  if (risen.to > 2 * risen.from && 2 * risen.from < caps.nodes) redraw()
  risenPeaks.nodes = risen.to
  feedback(risenPeaks, caps)
}

/** A session's object both the frame's path and the streaming hold: its `run` — the runtime the
 *  frame reads is a spread of the one the streaming was made with (`createWebgpuPagesRuntime`). */
type Session = { readonly run: object }

/** `session` draws its shadows with the set `res`: the streaming reads its requests. */
export const notePagedShadowRequestSet = ({ run }: Session, res: PagedShadowResources) =>
  void sets.set(run, res)

/** The shadow views' requests of the set `session` noted, landed or on their way, let go at a compaction of its ranks: they
 *  name the packed ranks before (`descentRequests`, `forget`). */
export function forgetPagedShadowRequests({ run }: Session) {
  const res = sets.get(run)
  if (res) requests.forget(res)
}

/** The views' readbacks `handed` with the shadow views' last requests behind them. */
export function pagedShadowMapRequestCuts({ run }: Session, handed: ViewReadbacks): ViewReadbacks {
  const res = sets.get(run)
  return res ? requests.behind(res, handed) : handed
}
