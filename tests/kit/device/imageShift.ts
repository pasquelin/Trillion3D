// What the house measures of a capture against its reference (`imageDiff`, `referenceDiff`: absolute
// channel errors over the whole image, their mean and 99.9th percentile, the mean LDR-FLIP) do not
// tell apart from a noise: the mean shift of each channel, which a stale light or shadow moves over
// the whole image, and the windows a defect in one place moves — the largest shift of a window,
// which a cell, a shadow or a light drawn otherwise moves, and the largest error of a window, which a
// structure drawn otherwise there raises while its errors of either sign cancel in the shift. A noise
// spread thin over the image moves none of them.

/** The side of the square windows, and the stride they slide by: half a side, so that any patch of
 *  half a side lies whole in one of them, the last window of a row or a column against its edge. */
const WINDOW = 8,
  STRIDE = WINDOW / 2

/** Where the windows along a side of `size` texels begin: every `STRIDE`, and against the far edge. */
function starts(size: number) {
  const at: number[] = []
  for (let s = 0; s + WINDOW <= size; s += STRIDE) at.push(s)
  if (size >= WINDOW && at.at(-1) !== size - WINDOW) at.push(size - WINDOW)
  return at
}

/** The mean difference of each colour channel of RGBA `a` from `b`, in 8-bit steps. */
export function meanShift(a: ArrayLike<number>, b: ArrayLike<number>) {
  const shift = [0, 0, 0]
  for (let k = 0; k < a.length; k += 4) for (let c = 0; c < 3; c++) shift[c] += a[k + c] - b[k + c]
  return shift.map((s) => s / (a.length / 4))
}

/** Over the windows of `WINDOW` texels a side of RGBA `a` and `b`, `width` texels wide, sliding by
 *  `STRIDE`, colour channel by channel, in 8-bit steps: the largest mean difference (`shift`) and
 *  the largest mean absolute difference (`error`). */
export function windowShifts(a: ArrayLike<number>, b: ArrayLike<number>, width: number) {
  const height = a.length / 4 / width,
    area = WINDOW * WINDOW
  let shift = 0,
    error = 0
  for (const y of starts(height))
    for (const x of starts(width))
      for (let c = 0; c < 3; c++) {
        let sum = 0,
          absolute = 0
        for (let j = 0; j < WINDOW; j++)
          for (let i = 0, k = ((y + j) * width + x) * 4 + c; i < WINDOW; i++, k += 4) {
            sum += a[k] - b[k]
            absolute += Math.abs(a[k] - b[k])
          }
        shift = Math.max(shift, Math.abs(sum) / area)
        error = Math.max(error, absolute / area)
      }
  return { shift, error }
}

/** Whether `test` holds at a pixel of the `width × height` image within `reach` pixels of pixel
 *  `index` (row after row) along each axis, that pixel among them, the pixels past the image's edges
 *  left out: `test` is handed the pixel's index. */
export function anyWithin(
  index: number,
  width: number,
  height: number,
  reach: number,
  test: (index: number) => boolean,
) {
  const x = index % width,
    y = (index - x) / width
  for (let py = Math.max(0, y - reach); py <= Math.min(height - 1, y + reach); py++)
    for (let px = Math.max(0, x - reach); px <= Math.min(width - 1, x + reach); px++)
      if (test(py * width + px)) return true
  return false
}
