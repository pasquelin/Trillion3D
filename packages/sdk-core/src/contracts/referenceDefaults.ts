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
