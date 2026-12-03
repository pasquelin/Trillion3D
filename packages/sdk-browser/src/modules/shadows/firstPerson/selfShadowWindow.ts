import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'

/** A rectangle of the drawn image: first column and row, one past the last. */
export type SelfShadowRect = readonly [number, number, number, number]

/** The low-resolution texels the trace and the filter run beyond the window's rim, so that the filter and the upsample find the texels they read traced: the upsample reads the
 *  texel round a pixel and the filter the ring round each of them. */
const WINDOW_MARGIN = 2

/**
 * The low-resolution window of a run over `rect` (first column and row, one past the last) of an image whose half-resolution grid is `lowWidth` by `lowHeight`: the rect at half
 * the resolution, with the margin, held to the grid — what the trace and the filter cover, where the full-resolution kernels cover the rect itself. Written into `into`, which it returns.
 */
export function selfShadowLowWindow(
  rect: ArrayLike<number>,
  lowWidth: number,
  lowHeight: number,
  into: [number, number, number, number],
) {
  into[0] = Math.max(0, (rect[0]! >> 1) - WINDOW_MARGIN)
  into[1] = Math.max(0, (rect[1]! >> 1) - WINDOW_MARGIN)
  into[2] = Math.min(lowWidth, ceilDiv(rect[2]!, 2) + WINDOW_MARGIN)
  into[3] = Math.min(lowHeight, ceilDiv(rect[3]!, 2) + WINDOW_MARGIN)
  return into
}
