/**
 * HOW A RUN OF THE REFLECTION CAPTURES ENDS, and what it tells their owner
 * (`ReflectionCaptures.run`): a still view never waits on a camera move for a capture the engine
 * owes, and a capture refused for good asks nothing more, so the view comes to rest.
 */

/** What the reflection captures tell their owner (`createReflectionCaptures`). */
export interface ReflectionCaptureHearers {
  /** A capture refused for good, or one of their programs refused. */
  failed(error: unknown): void
  /** Their programs, started after the session's first image, settled
   *  (`createReflectionCapturePipelines`): the views are drawn again, the captures due. */
  landed(): void
  /** A capture made between two images, its record written: the views are drawn again, lit with
   *  it, a still one too. */
  captured(): void
  /** A run made no cube while another capture is due: the views are drawn once, whose look starts
   *  it. */
  due(): void
}

/** How a run ended: its cube made; none and the captures moved on — the capture refused for good,
 *  not drawn again until its key moves, or its layer made again while it was drawn —; or one the
 *  engine could not start yet (`retryable`), asked again at a later look. */
export type RunEnd = 'made' | 'moved' | 'waits'

/** A refusal asked again later: the capture slot held by another capture (`SURFACE_CAPTURE_BUSY`,
 *  its release asking the look, `captureSlotFreed`), or nothing the engine can draw yet
 *  (`CAPTURE_NOT_READY`, what readies it drawing the views as it lands). */
export const retryable = (error: unknown) =>
  error instanceof Error && /^(SURFACE_CAPTURE_BUSY|CAPTURE_NOT_READY)/.test(error.message)

/** What a run that ended `end` tells, `due` whether a capture is due after it: a cube made draws
 *  the views again, lit with it, whose look starts the next; a run that made none while one is due
 *  asks that look, once; one that waits asks nothing, what kept it asking its own as it lets go. */
export function tellRunEnd(end: RunEnd, due: boolean, told: ReflectionCaptureHearers) {
  if (end === 'made') told.captured()
  else if (end === 'moved' && due) told.due()
}
