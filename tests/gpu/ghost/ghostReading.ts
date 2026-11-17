// What a ghost proof reads of its images (#1598), a moved world's against what its law reads it
// against. The twin law (`ghostPlay.ts`), a chart whose pass keeps its mover's mark inside its
// boxes — the image's history, its own chart's and the contact shadow's —: against its twin's, the
// same chart walking the same motion on the same sequences, its mover's mark hidden till the stop;
// everything but what the past keeps of the mark is drawn alike in both, so the difference is the
// trail: a pixel the mover left, in motion and after the stop, is the twin's past the images its
// pass takes to follow a mover (`ghostPasses.ts`); once the pass's forgetting images after the
// stop have passed, every pixel is, by region (`wake.ts`). The presence law (`presencePlay.ts`), a
// chart whose pass carries its mover's mark past its boxes — the bounce, a shadow's filtered tail,
// the reflections' imprints, every pass at once —: against a world that always stood at the pose the
// moved one shows, on the pixels round which that world is smooth (`smoothOf`) — the left pixels
// by age, the room it never covered, every pixel by region from the forgetting images on. Both
// read a trail as what a pixel shares with its neighbours (`tolerance.ts`): (a) each pixel, each
// channel, to the histories' residue and what is its own — the store's rounding, the display's
// dither —, (b) the signed mean of a block round each pixel read to the residue (`blocks.ts`). A
// reading of the pixels left says beside its verdict how many differ at all and by how many levels
// at most: the size of the tail under its bound. The mover's signature (`GhostDressed.signature`)
// tells where its mark shows at rest: the chart's soundness.
import type { Vec3 } from '../../../bench/kit/charts/chart.ts'
import { channelDifference } from '../../kit/device/differingPixels.ts'
import { blocksOf, type Blocks } from './blocks.ts'
import { pixelPast, type Tolerance } from './tolerance.ts'
import { MOVER, NEVER, RIM, ROOM, WAKE, type CoverAges } from './wake.ts'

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

/** The youngest and the oldest of the ages told it (`add`), every age a pixel left has, one at
 *  least. */
function agesSpan() {
  let youngest = Infinity,
    oldest = 0
  return {
    add(age: number) {
      youngest = Math.min(youngest, age)
      oldest = Math.max(oldest, age)
    },
    get: (): Ages => (oldest > 0 ? [youngest, oldest] : null),
  }
}

/** What a reading of the pixels left holds them to: past `within` images since the mover left —
 *  those its pass takes to follow it, in motion the motion blur's streak —, `tolerance`, on images
 *  `width` pixels to a row. */
export type Held = { within: number; tolerance: Tolerance; width: number }

/** The pixels the mover left — covered once, not now — at image `j`: those `skip` holds (its edges,
 *  and for the presence law the truth image's rough pixels), not read (`skipped`); the others, left
 *  (`left`); of them, those past the images `held` lets off read: how many differ from `against`'s —
 *  the twin's, or the truth image's — at all (`differ`) and by the most levels in a channel (`most`),
 *  the tail under the bound, said beside the verdict; how many a channel of which passes what the
 *  tolerance lets it (`over`, a), by the most levels (`overBy`); the blocks round them (`blocks`,
 *  b); the span of the ages of both. Counts and a range, whatever the images hold. A reading that
 *  skipped every pixel left proved nothing. */
export function leftOver(
  live: Uint8Array,
  against: Uint8Array,
  ages: CoverAges,
  j: number,
  skip: Uint8Array,
  { within, tolerance, width }: Held,
) {
  let left = 0,
    skipped = 0,
    differ = 0,
    most = 0,
    over = 0,
    overBy = 0
  const span = agesSpan()
  const read = new Uint8Array(skip.length)
  for (let p = 0; p < skip.length; p++) {
    const age = ages.age(p, j)
    if (age === NEVER || age === 0) continue
    if (skip[p]) {
      skipped++
      continue
    }
    left++
    if (age <= within) continue
    read[p] = 1
    const levels = channelDifference(live, against, 4 * p)
    if (levels > 0) differ++
    most = Math.max(most, levels)
    if (!pixelPast(tolerance, live, against, 4 * p)) continue
    over++
    overBy = Math.max(overBy, levels)
    span.add(age)
  }
  const blocks = blocksOf(live, against, read, width, tolerance.block, (p) =>
    span.add(ages.age(p, j)),
  )
  return { left, skipped, differ, most, over, overBy, blocks, ages: span.get() }
}

/** The left pixels read after the stop, image by image, folded (`foldAfter`): how many images held
 *  pixels or blocks over, the first and the last of them, the span of the ages over across them,
 *  and the worst — its image, its pixels read and over, its blocks over. None while no image held
 *  any. */
export type AfterFold = {
  images: number
  first: number
  last: number
  ages: readonly [number, number]
  worst: { image: number; left: number; over: number; blocks: number }
} | null

/** `fold` with the reading `read` (`leftOver`) of the image `image` after the stop folded in. */
export function foldAfter(
  fold: AfterFold,
  image: number,
  read: Pick<ReturnType<typeof leftOver>, 'left' | 'over' | 'ages'> & {
    blocks: Pick<Blocks, 'over'>
  },
): AfterFold {
  const { left, over, ages } = read
  if (!ages) return fold
  const here = { image, left, over, blocks: read.blocks.over }
  if (!fold) return { images: 1, first: image, last: image, ages, worst: here }
  const worse = over + here.blocks > fold.worst.over + fold.worst.blocks
  return {
    images: fold.images + 1,
    first: fold.first,
    last: image,
    ages: [Math.min(fold.ages[0], ages[0]), Math.max(fold.ages[1], ages[1])],
    worst: worse ? here : fold.worst,
  }
}

/** A count for each region at rest (`restRegions`). */
type ByRegion = { room: number; wake: number; mover: number; rim: number }
const byRegion = (): ByRegion => ({ room: 0, wake: 0, mover: 0, rim: 0 })
const NAMES = { [ROOM]: 'room', [WAKE]: 'wake', [MOVER]: 'mover', [RIM]: 'rim' } as const

/** A box of pixels: first column and row, last column and row, rows from the bottom; none, empty. */
type Box = [number, number, number, number] | null

/** `box` grown to hold the pixel at column `x`, row `y`: that pixel alone where it was empty. */
const holding = (box: Box, x: number, y: number): Box =>
  box
    ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]
    : [x, y, x, y]

/** Of the pixels `read` holds — every one where left out —, those of each region of `regions` a
 *  channel of which passes what `tolerance` lets it differ from `against`'s by (`counts`, a); the
 *  blocks round them (b), read, over by the region of their pixel, and their largest mean
 *  (`blocks`); and the box all those over lie in (none where none does). */
export function apartByRegion(
  live: Uint8Array,
  against: Uint8Array,
  regions: Uint8Array,
  width: number,
  tolerance: Tolerance,
  read?: Uint8Array,
) {
  const counts = byRegion(),
    blocked = byRegion()
  const over: { box: Box } = { box: null }
  const past = (p: number, into: ByRegion) => {
    into[NAMES[regions[p] as keyof typeof NAMES]]++
    over.box = holding(over.box, p % width, Math.floor(p / width))
  }
  const mask = read ?? new Uint8Array(regions.length).fill(1)
  for (let p = 0; p < regions.length; p++)
    if (mask[p] && pixelPast(tolerance, live, against, 4 * p)) past(p, counts)
  const found = blocksOf(live, against, mask, width, tolerance.block, (p) => past(p, blocked))
  return { counts, blocks: { read: found.read, over: blocked, most: found.most }, box: over.box }
}

/** `|live − against|` eight times over, opaque: the difference image a failing proof writes. */
export function differenceImage(live: Uint8Array, against: Uint8Array) {
  const out = new Uint8Array(live.length)
  for (let i = 0; i < live.length; i++)
    out[i] = (i & 3) === 3 ? 255 : Math.min(255, 8 * Math.abs(live[i]! - against[i]!))
  return out
}
