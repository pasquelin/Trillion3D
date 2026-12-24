/** What tells whether a persistent view (`WebgpuView`) is still asked: whether it is parked, the main image the page last asked it beside
 *  and the main images between its last two asks (`renderWebgpuView`), none for a view the page never asked. */
export type AskedView = {
  readonly parked?: boolean
  readonly drawnBeside?: number
  readonly every?: number
}

/** The main images a view's last ask may lag before it counts as no longer asked: twice its
 *  rhythm, one image at least a gap, and never more than `most`. */
const askedSlack = (view: AskedView, most: number) =>
  Math.min(most, 2 * Math.max(1, view.every ?? 1))

/** Whether `view` is asked no more at main image `mainImages`: parked (`WebgpuView.parked`: a planar reflection out of view, the marked depth
 *  no object asks), or no longer asked by the page — its last ask (`drawnBeside`, stamped drawn or held) lags the main images by more than
 *  twice its own rhythm (`every`, one at least: a view asked twice in an image has a rhythm of none): a viewport hidden, a panel closed,
 *  within a bounded run of images. A view asked and held at rest is asked still, and one whose asks are uneven — throttled by time, its
 *  gaps 3, 3, 4 — stays within the slack. `most` bounds the slack of who asks images till the view has left. */
export const viewLeft = (view: AskedView, mainImages: number, most = Infinity) =>
  !!view.parked || mainImages - (view.drawnBeside ?? mainImages) > askedSlack(view, most)
