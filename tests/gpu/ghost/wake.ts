// Where a chart's motion moved its image (#1598), known exactly from the motion: the pixels its boxes
// (`GhostDressed.boxes`) cover at a pose (`coverOf`, `bench/kit/charts/screen.ts`, which a contact
// sheet's page reads too), how many images ago a pixel was last covered, and the regions a
// ghost proof reads: the wake (swept and left), the mover where it is, the rest of the room. Masks
// are in the capture's order, the bottom row first, a byte a pixel.
import type { Screen } from '../../../bench/kit/charts/screen.ts'
import { clamp } from '../../../packages/math/src/scalar/reals.ts'

export { coverOf, type Screen } from '../../../bench/kit/charts/screen.ts'

/** The pixels around an edge an image may draw otherwise in motion than at rest — the temporal
 *  pass's jitter and filter reach two (`tests/gpu/taa/temporal-antialiasing.gpu.ts`) —, left out
 *  of the wake and of the room around a moving silhouette. */
const EDGE_PIXELS = 2

/** The most images back a pixel's age is told (`ages`): 255, never covered in them. */
export const AGES = 8
const NEVER = 255

/** `mask` grown by `reach` pixels each way (a square), a fresh mask. */
export function grown({ width, height }: Screen, mask: Uint8Array, reach = EDGE_PIXELS) {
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

/** Each pixel's age over `covers`, the masks of the last images, the newest last: the images since
 *  it was last covered, 0 covered now, `NEVER` in none of them. */
export function ages(covers: readonly Uint8Array[]) {
  const newest = covers.length - 1
  const out = new Uint8Array(covers[newest]!.length).fill(NEVER)
  for (let back = Math.min(AGES, newest); back >= 0; back--) {
    const mask = covers[newest - back]!
    for (let p = 0; p < out.length; p++) if (mask[p]) out[p] = back
  }
  return out
}

/** The regions of an image at rest after a motion: the room (0), the wake — swept, left, off the
 *  mover's edges — (1), the mover where it rests and its edges (2), the swept screen's own edges
 *  (3). */
export const ROOM = 0,
  WAKE = 1,
  MOVER = 2,
  RIM = 3

/** The region of each pixel once the boxes, which swept `sweep`, rest on `rest`. */
export function restRegions(screen: Screen, sweep: Uint8Array, rest: Uint8Array) {
  const mover = grown(screen, rest),
    near = grown(screen, sweep)
  return sweep.map((swept, p) => (mover[p] ? MOVER : swept ? WAKE : near[p] ? RIM : ROOM))
}
