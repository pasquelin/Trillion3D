/** Whether a held frame held a still image (`frameHeld`), not one held empty on an answer or on
 *  targets (`heldEmpty`): an image of the view's number, which the page waits for
 *  (`advanceImageNumber`). */
export const heldStill = (run: { readonly frameHeld: boolean; readonly heldEmpty: boolean }) =>
  run.frameHeld && !run.heldEmpty

/**
 * THE IMAGE NUMBER — the session's (`run.frame`, from 0 at each opening) and the world's
 * (`ImageClock.images`, never restarted) —, advanced once per frame entry (`renderWebgpuPages`) after the image's passes have encoded, so that the hold's decision and every pass read the same number.
 * An image drawn counts, and so does a still image held (`heldStill`): the page waits for it. A frame held on an answer in flight or on targets not granted drew nothing and is no image:
 * the number depends on the scene and the images drawn, never on how long a compile took.
 */
export function advanceImageNumber(
  run: { frame: number; readonly frameHeld: boolean; readonly heldEmpty: boolean },
  held: boolean,
  clock: { images: number } | null,
) {
  if (held && !heldStill(run)) return
  run.frame++
  // The world's number moves with the main view's own images (`clock`): no session restarts it,
  // and the views beside it and the captures share the main image's (`ImageClock`).
  if (clock) clock.images++
}
