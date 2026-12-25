import type { FrameVerdict } from '../../../../../sdk-core/src/contracts/metrics.ts'

/** What tells whether a persistent view (`WebgpuView`) is still asked: whether it is parked, the main image the page last asked it beside
 *  and the main images between its last two asks (`renderWebgpuView`), none for a view the page never asked. */
export type AskedView = {
  readonly parked?: boolean
  readonly drawnBeside?: number
  readonly every?: number
}

/** The main images a view's last ask may lag before it counts as no longer asked: twice its
 *  rhythm, one image at least a gap. */
const askedSlack = (view: AskedView) => 2 * Math.max(1, view.every ?? 1)

/** Whether `view` is asked no more at main image `mainImages`: parked (`WebgpuView.parked`: a planar reflection out of view, the marked depth
 *  no object asks), or no longer asked by the page — its last ask (`drawnBeside`, stamped drawn or held) lags the main images by more than
 *  twice its own rhythm (`every`, one at least: a view asked twice in an image has a rhythm of none): a viewport hidden, a panel closed,
 *  within a bounded run of images. A view asked and held at rest is asked still, and one whose asks are uneven — throttled by time, its
 *  gaps 3, 3, 4 — stays within the slack. */
export const viewLeft = (view: AskedView, mainImages: number) =>
  !!view.parked || mainImages - (view.drawnBeside ?? mainImages) > askedSlack(view)

/** What tells whether a view may yet be drawn for the light it waits for. */
export type FlownView = Omit<AskedView, 'every'> & {
  /** Its host draws it at its turn till it is removed, however rare its turns are (`WebgpuViewOptions.scheduled`). */
  readonly scheduled?: boolean
  /** Its last asks, one after the other, that had no targets to draw into (`noteAnswer`). */
  readonly refusedAsks?: number
}

/** The main images a view waited for has to be asked in, and the asks it has to be given its targets in. */
const LONGEST_WAIT = 60

/** Whether no image of `view` is to come for the light it waits for: parked; asked no more by a host that never said it would; or asked
 *  again and again without targets to draw into, which the device refuses. */
export const drawnNoMore = (view: FlownView, mainImages: number) =>
  !!view.parked ||
  (!view.scheduled && mainImages - (view.drawnBeside ?? mainImages) > LONGEST_WAIT) ||
  (view.refusedAsks ?? 0) > LONGEST_WAIT

/** An ask of `view` is answered by `verdict`: `targetsAwaited`, the device had not granted the targets it asks. One held on an answer in flight,
 *  a new try of those targets among them, tells nothing yet: the count stands. */
export function noteAnswer(
  view: { refusedAsks?: number },
  verdict: FrameVerdict | null | undefined,
) {
  if (verdict === 'targetsAwaited') view.refusedAsks = (view.refusedAsks ?? 0) + 1
  else if (verdict !== 'heldOnAnswer') view.refusedAsks = 0
}
