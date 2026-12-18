// The session's two counts kept apart in tests (`advanceImageNumber`): `run.frame`, which every
// frame that encoded moves, and `run.images`, which only an image drawn or held still moves. A
// fixture that moved them as one (`images = ++frame`) hid every count read in place of the other —
// a frame number stored, then compared with an images-based one (#1618).
import { advanceImageNumber } from './imageNumber.ts'

/** The frames a fixture's session encoded and drew no image at before its first (a loading's
 *  frames asked and not drawn, `notDrawn`): `run.frame` is ahead of `run.images` by them. */
export const FRAMES_NOT_DRAWN = 3

/** A session's counts as it opens, at no frame and no image, neither held. */
export const sessionRun = () => ({
  ...{ frame: 0, images: 0, viewFrames: 0, viewImages: 0 },
  ...{ frameHeld: false, heldEmpty: false },
})

/** `n` frames that encoded and drew no image (`notDrawn`): the frame moves, the images do not. */
export function framesNotDrawn(run: Parameters<typeof advanceImageNumber>[0], n = 1) {
  for (let k = 0; k < n; k++) advanceImageNumber(run, false, null, false)
}

/** An image counted at the end of a frame entry: the frame and the images each move on by one,
 *  the session's and the drawn view's. */
export function imageCounted(run: Parameters<typeof advanceImageNumber>[0]) {
  advanceImageNumber(run, false, null)
}

/** A session at image `n` whose one view drew every image: its frame and images, and the view's, are all `n`. */
export function atImage(
  run: { frame: number; images: number; viewFrames: number; viewImages: number },
  n: number,
) {
  run.frame = run.images = run.viewFrames = run.viewImages = n
}
