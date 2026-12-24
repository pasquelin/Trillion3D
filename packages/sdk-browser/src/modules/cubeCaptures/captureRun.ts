/**
 * HOW A RUN OF THE CUBE CAPTURES ENDS, and what it tells their owner
 * (`CubeCaptures.run`): a still view never waits on a camera move for a capture the engine
 * owes, and a capture refused for good asks nothing more, so the view comes to rest.
 */

/** What the cube captures tell their owner (`createCubeCaptures`). */
export interface CubeCaptureHearers {
  /** A capture refused for good, or one of their programs refused. */
  failed(error: unknown): void
  /** Their programs, started after the session's first image, settled
   *  (`createCubeCapturePipelines`): the views are drawn again, the captures due. */
  landed(): void
  /** A capture made between two images, its record written: the views are drawn again, lit with
   *  it, a still one too. */
  captured(): void
  /** A run made no cube while another capture is due: the views are drawn once, whose look starts
   *  it. */
  due(): void
  /** A run made no cube and none is due after it: nothing is drawn, the image shown already lit with every cube made. */
  rested(): void
}

/** How a run ended: its cube made; a face of a capture redone drawn, its cube not yet whole; none
 *  and the captures moved on — the capture refused for good, not drawn again until its key moves,
 *  or its layer made again while it was drawn —; or one the engine could not start yet
 *  (`retryable`, `../../frame/io/captureSlot.ts`), asked again at a later look. */
export type RunEnd = 'made' | 'drawn' | 'moved' | 'waits'

/** What a run that ended `end` tells, `due` whether a capture is due after it: a cube made draws
 *  the views again, lit with it, whose look starts the next; a face drawn, or a run that made none
 *  while one is due, asks that look, once — a face an image —; one that made none, none due, says so, no image asked; one that waits asks nothing, what
 *  kept it asking its own as it lets go. */
export function tellRunEnd(end: RunEnd, due: boolean, told: CubeCaptureHearers) {
  if (end === 'made') told.captured()
  else if (end === 'drawn' || (end === 'moved' && due)) told.due()
  else if (end === 'moved') told.rested()
}
