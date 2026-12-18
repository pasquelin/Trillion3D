import { frameStart } from '../../frame/scheduling.ts'

/**
 * A world's clock of its images, kept in its record of the frame's time (`TimeRecord.clock`) so
 * every session it opens reads the same one: the next image's number, which no session restarts
 * (a session's own, `run.images`, starts again at each reopening), and when the world started on
 * the frames' clock (`frameStart`, the display frame's timestamp). Every record of an image — its
 * metrics, its row of the frame's time, its why — is stamped from it (`images`, `imageAtMs`), so a figure
 * read anywhere names the image it belongs to, and the time a screenshot shows finds it.
 */
export interface ImageClock {
  /** The number the next image takes: an image drawn or held still moves it on, as `run.images`;
   *  a frame asked and not drawn (`notDrawn`) does not, though it moves `run.frame`. */
  images: number
  readonly startMs: number
}

/** A world's clock of its images, started now. */
export const createImageClock = (): ImageClock => ({ images: 0, startMs: frameStart() })

/** The time of the image under way on `clock` since the world started, whole ms, at the display
 *  frame it belongs to: the one precision every record of it keeps. */
export const imageAtMs = (clock: ImageClock) => Math.round(frameStart() - clock.startMs)
