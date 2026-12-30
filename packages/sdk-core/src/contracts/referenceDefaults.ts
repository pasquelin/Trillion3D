/** The least `holdFrames` asked: a view holds once two frames running say so. */
export const LEAST_HOLD_FRAMES = 2

/** The supersampled capture's defaults (`WorldOptions.reference`): what the engine draws with
 *  where the page asks none, and what the options' schema says it draws with — one number, read
 *  by both. */
export const REFERENCE_DEFAULTS = {
  /** Samples per pixel and axis, a power of two: the image is the mean of `factor²` frames. */
  factor: 8,
  /** The most frames a capture draws waiting for the view to hold its image. */
  holdFrames: 600,
  /** The most seconds it waits so. */
  holdSeconds: 60,
  /** The most seconds its samples take once the view holds. */
  samplesSeconds: 600,
} as const
