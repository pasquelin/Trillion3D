// The ghost judge (#1598): a live picture of a moving path held to the reference of the same
// instant — the world standing, no history of the image — by the LDR-FLIP error of each pixel.
// A shot gives the map's mean, 95th percentile and worst pixel, its mean inside the disocclusion
// mask, and the settled picture's mean (a still image's own error, told apart from motion's); a
// path gives the spread of those over its frames and the frames ranked worst first. Maps are made
// here and handed back; a path keeps only the numbers (`JudgedFrame`), never a map a frame.
import { mean, summaryOf } from '../../../packages/math/src/scalar/quantile.ts'
import {
  flipBetween,
  flipImage,
  mapMeanIn,
  mapQuantile,
  mapWorst,
  type FlipImage,
} from '../../runner/references/flip.ts'

/** An 8-bit RGBA picture, rows top first: what `decodePng` gives. */
export type Picture = { width: number; height: number; rgba: Uint8Array }

/** What one shot comes to, LDR-FLIP errors in [0, 1]. */
export interface ShotNumbers {
  /** The mean, nearest-rank 95th percentile and largest error of the live picture's pixels. */
  mean: number
  p95: number
  worst: number
  /** The mean error inside the mask; `null` with no mask, or one that holds no pixel. */
  inMask: number | null
  /** The settled picture's mean error against the same reference; `null` with none. */
  settledMean: number | null
}

/** A shot's numbers and its error map, one value a pixel: drop the map once it is used. */
export interface ShotError extends ShotNumbers {
  map: Float32Array
}

/** Refuses a picture that is not of `reference`'s size. */
export function sameSize(reference: Picture, what: string, other: Picture) {
  if (other.width !== reference.width || other.height !== reference.height)
    throw new Error(
      `BENCH_GHOST_SIZE: a ${what} of ${other.width}×${other.height} against a reference of ${reference.width}×${reference.height}`,
    )
}

/** The `live` picture held to `reference` (`flipMap`); `settled`, the live pipeline converged on
 *  the standing instant, held to it too; the map read inside `mask` (one byte a pixel, not 0
 *  where it holds). */
export function judgeShot(
  live: Picture,
  reference: Picture,
  options: { settled?: Picture; mask?: Uint8Array | null } = {},
): ShotError {
  const { settled, mask } = options,
    { width, height } = reference
  sameSize(reference, 'live picture', live)
  if (settled) sameSize(reference, 'settled picture', settled)
  const read = (picture: Picture) => flipImage(picture.rgba, width, height)
  return judgeRead(read(live), read(reference), { settled: settled && read(settled), mask })
}

/** `judgeShot` of pictures LDR-FLIP has read (`flipImage`): a reference read once for every play
 *  held to it, a play's picture read once for the reference and for the plays held to it. */
export function judgeRead(
  live: FlipImage,
  reference: FlipImage,
  options: { settled?: FlipImage; mask?: Uint8Array | null } = {},
): ShotError {
  const { settled, mask } = options,
    { width, height } = reference
  if (mask && mask.length !== width * height)
    throw new Error(`BENCH_GHOST_SIZE: a mask of ${mask.length} pixels on ${width}×${height}`)
  const map = flipBetween(reference, live)
  return {
    mean: mean(map),
    p95: mapQuantile(map, 0.95),
    worst: mapWorst(map),
    inMask: mask ? mapMeanIn(map, mask) : null,
    settledMean: settled ? mean(flipBetween(reference, settled)) : null,
    map,
  }
}

/** A number's mean, nearest-rank 95th percentile and largest value over a path's frames. */
export interface FrameSpread {
  mean: number
  p95: number
  worst: number
}

/** A frame of a path and its numbers (a `ShotError` fits, its map unread). */
export type JudgedFrame = { frame: number; error: ShotNumbers }

/** What a path comes to over its frames. */
export interface PathError {
  frames: number
  /** The spread of the per-frame mean, and of the per-frame 95th percentile. */
  mean: FrameSpread
  p95: FrameSpread
  /** The spread of the per-frame error inside the mask, over the frames that have one; `null`
   *  when none has. */
  inMask: FrameSpread | null
  /** The spread of the settled pictures' mean error, over the frames that have one. */
  settled: FrameSpread | null
  /** Every frame, the largest per-frame mean first (`worseFirst`). */
  worstFrames: number[]
}

/** A frame and its mean error, as a ranking reads them. */
type Ranked = { frame: number; mean: number }

/** The order of the frames worst first: the larger mean first — the number every bench row
 *  reports —, the earlier frame first between equals, so a ranking never depends on the input's
 *  order. */
export const worseFirst = (a: Ranked, b: Ranked) => b.mean - a.mean || a.frame - b.frame

/** `FrameSpread` of the values that are not `null`; `null` when none is. */
function frameSpread(values: readonly (number | null)[]): FrameSpread | null {
  const found = summaryOf(values.filter((v): v is number => v !== null))
  return found && { mean: found.mean, p95: found.p95, worst: found.max }
}

/** The spread of a path's per-frame numbers over its frames, and the frames ranked worst first. */
export function judgePath(shots: readonly JudgedFrame[]): PathError {
  if (!shots.length) throw new Error('BENCH_GHOST_EMPTY: a path judged with no frame')
  const of = (key: keyof ShotNumbers) => frameSpread(shots.map(({ error }) => error[key]))
  return {
    frames: shots.length,
    mean: of('mean')!,
    p95: of('p95')!,
    inMask: of('inMask'),
    settled: of('settledMean'),
    worstFrames: shots
      .map(({ frame, error }) => ({ frame, mean: error.mean }))
      .sort(worseFirst)
      .map(({ frame }) => frame),
  }
}
