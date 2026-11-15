// Where a chart's motion moved its image (#1598), known exactly from the motion: its images and the
// share of its scale each is drawn at, the pixels its boxes (`GhostDressed.boxes`) cover at a pose
// (`coverOf`, `bench/kit/charts/screen.ts`, which a contact sheet's page reads too), how many images
// ago a pixel was last covered, and the regions a ghost proof reads: the wake (swept and left), the
// mover where it is, the rest of the room. Masks are in the capture's order, the bottom row first, a
// byte a pixel.
import type { ChartMotion } from '../../../bench/kit/charts/chart.ts'
import type { Screen } from '../../../bench/kit/charts/screen.ts'
import { clamp } from '../../../packages/math/src/scalar/reals.ts'

export { coverOf, type Screen } from '../../../bench/kit/charts/screen.ts'

/** `mask` grown by `reach` pixels each way (a square), a fresh mask: what a pass that draws a
 *  surface `reach` pixels past its edge may show of it (`ghostPasses.ts`, `edgeReach`). */
export function grown({ width, height }: Screen, mask: Uint8Array, reach: number) {
  const across = new Uint8Array(mask.length),
    out = new Uint8Array(mask.length)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let d = -reach; d <= reach; d++)
        if (mask[y * width + clamp(x + d, 0, width - 1)]) {
          across[y * width + x] = 1
          break
        }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let d = -reach; d <= reach; d++)
        if (across[clamp(y + d, 0, height - 1) * width + x]) {
          out[y * width + x] = 1
          break
        }
  return out
}

/** The images of `motion` at `cadence`: image `j` at `j / cadence` seconds, the last — its stop —
 *  the first at or past its end. */
export const framesOf = (motion: ChartMotion, cadence: number) =>
  Math.ceil(motion.seconds * cadence - 1e-6)

/** The image of the motion `t` seconds in at `cadence`. */
export const imageAt = (t: number, cadence: number) => Math.round(t * cadence)

/** The share of its scale image `j` of a motion of `frames` images is drawn at: `scaleStep` from
 *  the motion's middle to its stop — a page's automatic resolution moving while the mover does —,
 *  the whole elsewhere and for a fixed scale (none). */
export const shareAt = (j: number, frames: number, scaleStep: number | null) =>
  scaleStep !== null && j >= Math.floor(frames / 2) && j < frames ? scaleStep : 1

/** A pixel's age never covered: no image of the motion covered it. */
export const NEVER = -1

/** The image each pixel was last covered at (`cover`), and what the motion swept so far: a pixel's
 *  age at image `j` is `j` less it, every image back, none told apart past a window. */
export function coverAges(pixels: number) {
  const last = new Int32Array(pixels).fill(NEVER)
  const swept = new Uint8Array(pixels)
  return {
    swept,
    /** Notes the mask the boxes cover at image `j`. */
    cover(mask: Uint8Array, j: number) {
      for (let p = 0; p < mask.length; p++)
        if (mask[p]) {
          last[p] = j
          swept[p] = 1
        }
    },
    /** The images since pixel `p` was last covered, at image `j`: 0 covered now, `NEVER` never. */
    age: (p: number, j: number) => (last[p] === NEVER ? NEVER : j - last[p]!),
  }
}
export type CoverAges = ReturnType<typeof coverAges>

/** The regions of an image at rest after a motion: the room (0), the wake — swept, left, off the
 *  mover's edges — (1), the mover where it rests and its edges (2), the swept screen's own edges
 *  (3); the edges `reach` pixels wide. */
export const ROOM = 0,
  WAKE = 1,
  MOVER = 2,
  RIM = 3

/** The region of each pixel once the boxes, which swept `sweep`, rest on `rest`, the edges `reach`
 *  pixels wide. */
export function restRegions(screen: Screen, sweep: Uint8Array, rest: Uint8Array, reach: number) {
  const mover = grown(screen, rest, reach),
    near = grown(screen, sweep, reach)
  return sweep.map((swept, p) => (mover[p] ? MOVER : swept ? WAKE : near[p] ? RIM : ROOM))
}

/** The pixels of the wake among `regions` (`restRegions`), and of them those `read` holds — every
 *  one where left out: a reading at rest that reads none of a wake proves nothing of it. */
export function wakeOf(regions: Uint8Array, read?: Uint8Array) {
  let pixels = 0,
    held = 0
  for (let p = 0; p < regions.length; p++) {
    if (regions[p] !== WAKE) continue
    pixels++
    if (!read || read[p]) held++
  }
  return { pixels, read: held }
}
