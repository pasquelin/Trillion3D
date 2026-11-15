// What a ghost proof reads of its images (#1598), a moved world's against what its law reads it
// against. The twin law (`ghostPlay.ts`), a chart whose pass keeps its mover inside its boxes — the
// image's history, a shadow map, a contact shadow, a reflection —: against its twin's, the same
// chart walking the same motion on the same sequences, its mover's mark hidden till the stop;
// everything but what the past keeps of the mark is drawn alike in both, so the difference is the
// trail: a pixel the mover left, in motion and after the stop, is the twin's past the images its
// pass takes to follow a mover (`ghostPasses.ts`) to the residue two histories keep under one
// display step each (`residueLevels`) — under a step is the engine's own definition of forgotten,
// in both worlds —; once the pass's forgetting images after the stop have passed, every pixel is,
// to that residue, by region (`wake.ts`). The presence law (`presencePlay.ts`), a chart whose pass
// carries its mover past its boxes — the bounce, every pass at once —: against a world that always
// stood at the pose the moved one shows, on the pixels round which that world is smooth
// (`smoothOf`) — the left pixels by age, the room it never covered, every pixel by region from the
// forgetting images on —, to a history's residue each. A reading of the pixels left says beside
// its verdict how many differ at all and by how many levels at most: the size of the tail under
// the residue. The mover's signature (`GhostDressed.signature`) tells where its mark shows at rest:
// the chart's soundness.
import type { Vec3 } from '../../../bench/kit/charts/chart.ts'
import { DISPLAY_STEPS } from '../../../packages/sdk-browser/src/lighting/bounce/screen/historyReady.ts'
import { channelDifference } from '../../kit/device/differingPixels.ts'
import { MOVER, NEVER, RIM, ROOM, WAKE, type CoverAges } from './wake.ts'

/** The display's levels over its range: a capture's channel is a byte. */
const LEVELS = 255

/** The levels a channel may differ by between two images where one history holds the share `share`
 *  of a change of the whole range that the other does not: the share of the range, rounded up — 0
 *  where it holds none, the two images then alike to the bit. */
export const levelsHeld = (share: number) => Math.ceil(share * LEVELS)

/** The histories that differ between a moved world and its twin once a change is followed: the
 *  moved world's, which forgets its motion, and the twin's, which forgets the mark it had hidden. */
const HISTORIES = 2

/** The levels a channel of a pixel the mover left may differ by between a moved world and its twin,
 *  in motion as at rest, past the images its pass takes to follow a mover: the residue of the two
 *  histories (`HISTORIES`) under one display step each — a history under a step of what it
 *  converges to is forgotten, by the engine's own definition (`DISPLAY_STEPS`, `imagesToForget`),
 *  so a tail under it is no trail, in either world —; none, to the bit, for a pass that keeps no
 *  history, which forgets in no image (`forget` 0). */
export const residueLevels = (forget: number) =>
  forget > 0 ? levelsHeld(HISTORIES / DISPLAY_STEPS) : 0

/** The signature of each pixel of `live` over `twin`, display levels: how much more of the mover's
 *  measure (`dot(rgb, signature)`) the live image holds there. */
export function excess(live: Uint8Array, twin: Uint8Array, signature: Vec3) {
  const out = new Float32Array(live.length / 4)
  for (let p = 0, i = 0; p < out.length; p++, i += 4)
    out[p] =
      (live[i]! - twin[i]!) * signature[0] +
      (live[i + 1]! - twin[i + 1]!) * signature[1] +
      (live[i + 2]! - twin[i + 2]!) * signature[2]
  return out
}

/** The pixels `shown` holds more of the signature than `hidden` on — two fresh worlds at rest on one
 *  sequence, the mover's mark shown and hidden —, among those `carrier` covers: a chart whose mark
 *  shows nowhere could never show a trail. */
export function signatureShown(
  shown: Uint8Array,
  hidden: Uint8Array,
  signature: Vec3,
  carrier: Uint8Array,
) {
  const values = excess(shown, hidden, signature)
  let carried = 0
  for (let p = 0; p < values.length; p++) if (carrier[p] && values[p]! > 0) carried++
  return { carried }
}

/** Whether no colour channel of `image`, `width` pixels to a row, spreads by more than `levels` over
 *  the 3 × 3 pixels round column `x`, row `y`. */
function spreadWithin(image: Uint8Array, width: number, x: number, y: number, levels: number) {
  for (let c = 0; c < 3; c++) {
    let lo = 255,
      hi = 0
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const value = image[4 * ((y + dy) * width + x + dx) + c]!
        if (value < lo) lo = value
        if (value > hi) hi = value
      }
    if (hi - lo > levels) return false
  }
  return true
}

/** The pixels round which `image`, `width` pixels to a row, is smooth: over each one's 3 × 3
 *  neighbourhood no colour channel spreads by more than `levels` — the inside of a surface, not an
 *  edge of a shape, a shadow or the sky. A pixel of the border, whose neighbourhood leaves the
 *  image, is not. A mask, a byte a pixel, rows as the image's. */
export function smoothOf(image: Uint8Array, width: number, levels: number) {
  const height = image.length / 4 / width
  const out = new Uint8Array(width * height)
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++)
      out[y * width + x] = spreadWithin(image, width, x, y, levels) ? 1 : 0
  return out
}

/** The youngest and the oldest age, in images since the mover left, of the pixels a reading found
 *  over; none where none was. */
type Ages = readonly [number, number] | null

/** The pixels the mover left — covered once, not now — at image `j`: those `skip` holds (its edges,
 *  and for the presence law the reference's rough pixels), not read (`skipped`); the others, read
 *  (`left`); of them, those past the images their age lets off (`allowed(age)` finite), how many
 *  differ from `against`'s — the twin's, or the reference's — at all (`differ`) and by the most
 *  levels in a channel (`most`): the tail under the bound, said beside the verdict; how many by
 *  more than `allowed(age)` levels (`over`), and the span of their ages: counts and a range,
 *  whatever the images hold. A reading that skipped every pixel left proved nothing. */
export function leftOver(
  live: Uint8Array,
  against: Uint8Array,
  ages: CoverAges,
  j: number,
  skip: Uint8Array,
  allowed: (age: number) => number,
) {
  let left = 0,
    skipped = 0,
    differ = 0,
    most = 0,
    over = 0,
    youngest = Infinity,
    oldest = 0
  for (let p = 0; p < skip.length; p++) {
    const age = ages.age(p, j)
    if (age === NEVER || age === 0) continue
    if (skip[p]) {
      skipped++
      continue
    }
    left++
    const bound = allowed(age)
    if (bound === Infinity) continue
    const levels = channelDifference(live, against, 4 * p)
    if (levels > 0) differ++
    most = Math.max(most, levels)
    if (levels <= bound) continue
    over++
    youngest = Math.min(youngest, age)
    oldest = Math.max(oldest, age)
  }
  const span: Ages = over ? [youngest, oldest] : null
  return { left, skipped, differ, most, over, ages: span }
}

/** The left pixels read after the stop, image by image, folded (`foldAfter`): how many images held
 *  pixels over, the first and the last of them, the span of the ages over across them, and the
 *  worst — its image, its pixels read and over. None while no image held any. */
export type AfterFold = {
  images: number
  first: number
  last: number
  ages: readonly [number, number]
  worst: { image: number; left: number; over: number }
} | null

/** `fold` with the reading `read` (`leftOver`) of the image `image` after the stop folded in. */
export function foldAfter(
  fold: AfterFold,
  image: number,
  read: Pick<ReturnType<typeof leftOver>, 'left' | 'over' | 'ages'>,
): AfterFold {
  const { left, over, ages } = read
  if (!ages) return fold
  const here = { image, left, over }
  if (!fold) return { images: 1, first: image, last: image, ages, worst: here }
  return {
    images: fold.images + 1,
    first: fold.first,
    last: image,
    ages: [Math.min(fold.ages[0], ages[0]), Math.max(fold.ages[1], ages[1])],
    worst: over > fold.worst.over ? here : fold.worst,
  }
}

/** A count for each region at rest (`restRegions`). */
type ByRegion = { room: number; wake: number; mover: number; rim: number }
const NAMES = { [ROOM]: 'room', [WAKE]: 'wake', [MOVER]: 'mover', [RIM]: 'rim' } as const

/** A box of pixels: first column and row, last column and row, rows from the bottom; none, empty. */
type Box = [number, number, number, number] | null

/** `box` grown to hold the pixel at column `x`, row `y`: that pixel alone where it was empty. */
const holding = (box: Box, x: number, y: number): Box =>
  box
    ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]
    : [x, y, x, y]

/** The pixels `read` holds — every one where left out — of each region of `regions` on which `live`
 *  differs from `against` by more than `levels` in a channel, and the box they lie in (none where
 *  none does). */
export function apartByRegion(
  live: Uint8Array,
  against: Uint8Array,
  regions: Uint8Array,
  width: number,
  levels: number,
  read?: Uint8Array,
) {
  const counts: ByRegion = { room: 0, wake: 0, mover: 0, rim: 0 }
  let box: Box = null
  for (let p = 0; p < regions.length; p++) {
    if ((read && !read[p]) || channelDifference(live, against, 4 * p) <= levels) continue
    counts[NAMES[regions[p] as keyof typeof NAMES]]++
    box = holding(box, p % width, Math.floor(p / width))
  }
  return { counts, box }
}

/** `|live − against|` eight times over, opaque: the difference image a failing proof writes. */
export function differenceImage(live: Uint8Array, against: Uint8Array) {
  const out = new Uint8Array(live.length)
  for (let i = 0; i < live.length; i++)
    out[i] = (i & 3) === 3 ? 255 : Math.min(255, 8 * Math.abs(live[i]! - against[i]!))
  return out
}
