// The pixels where two images of one size differ by more than a threshold, located: what the proofs that
// compare an image with its reference read of where they differ (`tests/gpu/paged-shadow/animatedCasterReading.ts`,
// `tests/gpu/lighting/perLightShadowReading.ts`).

/** The box of the pixels found: first column and row, last column and row; none where none is. */
type PixelBox = [number, number, number, number] | null

/** The greatest difference of the colour channels of the pixel whose first byte is `i`, between `a` and `b`. */
export const channelDifference = (a: ArrayLike<number>, b: ArrayLike<number>, i: number) =>
  Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]))

/**
 * Visits each pixel of `image` more than `threshold` levels from `reference` in a colour channel, `width`
 * pixels to a row, in reading order — `found(i, x, y, rank)`: its first byte, its column and row, and its
 * place among the pixels found, 0 the first — and returns the box holding them.
 */
export function locateDiffering(
  image: ArrayLike<number>,
  reference: ArrayLike<number>,
  width: number,
  threshold: number,
  found: (i: number, x: number, y: number, rank: number) => void,
): PixelBox {
  let box: PixelBox = null
  for (let i = 0, rank = 0; i < image.length; i += 4) {
    if (channelDifference(image, reference, i) <= threshold) continue
    const x = (i / 4) % width,
      y = Math.floor(i / 4 / width)
    box ??= [x, y, x, y]
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], y)
    box[2] = Math.max(box[2], x)
    box[3] = Math.max(box[3], y)
    found(i, x, y, rank++)
  }
  return box
}
