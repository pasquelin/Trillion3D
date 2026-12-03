// What a channel of a moved world's pixel may stand apart from what a ghost proof reads it against
// (#1598), each part read where the engine states it. A trail is a difference a pixel shares with
// its neighbours; a difference a pixel holds alone is its own: the history of the image rounds each
// pixel into its store by a draw of its own (`historyColorText`, `resolveWgsl.ts`), the display
// dithers each by a draw of its own (`ditherOf`, `finishWgsl.ts`). So a reading holds (a) each
// pixel, each channel, to the histories' residue (`residueLevels`) plus what is its own — the
// dither where the two images draw it at other images (`DITHER_LEVELS`), one step of the history's
// store at the pixel's level (`storeSteps`) —, and (b) the signed mean of each channel over a block
// round each pixel read to the residue, what is own to the pixels averaging out over it
// (`Tolerance.block`, `blocks.ts`).
import { DISPLAY_STEPS } from '../../../packages/sdk-browser/src/lighting/bounce/screen/historyReady.ts'
import { FILM } from '../../../packages/sdk-browser/src/lighting/filmCurveConstants.ts'
import { linearToSrgb } from '../../../packages/math/src/color/color.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'

/** The display's levels over its range: a capture's channel is a byte. */
const LEVELS = 255

/** The levels a channel may differ by between two images where one history holds the share `share`
 *  of a change of the whole range that the other does not: the share of the range, rounded up — 0
 *  where it holds none, the two images then alike to the bit. */
export const levelsHeld = (share: number) => Math.ceil(share * LEVELS)

/** The histories that differ between a moved world and what it is read against once a change is
 *  followed: the moved world's, which forgets its motion, and the other's — the twin's, which
 *  forgets the mark it had hidden, or the truth image's, which forgot its loading. */
const HISTORIES = 2

/** The levels a channel may differ by between a moved world and what it is read against past the
 *  images its pass takes to follow a mover, in motion as at rest: the residue of the two histories
 *  (`HISTORIES`) under one display step each — a history under a step of what it converges to is
 *  forgotten, by the engine's own definition (`DISPLAY_STEPS`, `imagesToForget`), so a tail under it
 *  is no trail, in either world —; none, to the bit, for a pass that keeps no history, which forgets
 *  in no image (`forget` 0). */
export const residueLevels = (forget: number) =>
  forget > 0 ? levelsHeld(HISTORIES / DISPLAY_STEPS) : 0

/** The levels the display's dither sets two images of one light apart by where they draw it at other
 *  images: it adds to each channel a triangular noise of one display step at most before the display
 *  rounds it (`ditherOf`, `finishWgsl.ts`; the step one level, `ditherStep`, `filmParams.ts`), drawn
 *  by the image's noise index (`noiseFrame`, `halton(frame & 7, …)`): two draws lie under two levels
 *  apart, two levels once rounded. None between two images drawn at one index — a world and its
 *  twin, on one sequence —; a world that always stood at a pose held at its own (`references.ts`). */
export const DITHER_LEVELS = 2

/** The steepest relative slope of the display's transform — by how much a share of light moves the
 *  display's value, as a share of that value —, read where the engine states it: the film curve of
 *  its default settings (`filmChannels`, `filmCurveWgsl.ts`; `FILM`, the charts grade nothing), in
 *  its toe, at its foot, 2·slope/(toeScale·ln 10) with no black clip (the defaults'), its straight
 *  run under half of that, its shoulder less; the sRGB transfer's is at most one (one on its line,
 *  0.98 where its power begins, less above), the exposure's one. 1.70 at the defaults: the display's
 *  slope is NOT at most one in relative terms — under some 25 levels a share of light moves the
 *  display by up to 1.7 times that share. On the grey axis, which the room's surfaces hold: the
 *  gamut's matrices mix a saturated pixel's channels, which this bound does not follow. */
const STEEPEST = (2 * FILM.slope) / (FILM.toeScale * Math.LN10)

/** The share below a value a secant of the transfer starts at. */
const SECANT = 1e-3

/** The most display levels a share `r` of light moves any value by, over `r`: the curve's slope in
 *  log light is at most slope/ln 10 (its straight run's; its toe and shoulder bend under it) and at
 *  most `STEEPEST` times its value, and the transfer's slope falls as its value grows past its line.
 *  Their product is the largest where the two bounds meet, at the curve's value toeScale/2 (0.225),
 *  where the transfer's slope is read by a secant just below it, the larger, the slope falling: 102
 *  levels at the defaults, a step of 2⁻⁵ moving a value by 3.2 levels at most. */
const MOST_LEVELS = (() => {
  const meet = FILM.toeScale / 2
  const transfer = (linearToSrgb(meet) - linearToSrgb(meet * (1 - SECANT))) / (meet * SECANT)
  return LEVELS * transfer * (FILM.slope / Math.LN10)
})()

/** What hides the light behind a level from its capture: half a level the display's rounding, a
 *  level its dither (`DITHER_LEVELS`). */
const HIDDEN_LEVELS = 1.5

/** The levels of the display step a history's residue already allows it (`residueLevels`): a
 *  history under one display step of what it converges to is forgotten (`DISPLAY_STEPS`). */
const RESIDUE_STEP = LEVELS / DISPLAY_STEPS

/** The levels one step of a store of `bits` mantissa bits moves a channel shown at each level past
 *  what the residue holds, 0 to 255, a table: a stochastic rounding into a float store moves a value
 *  to one of the two it holds round it, a step of at most `2⁻ᵇⁱᵗˢ` of it apart (`ditherFloat`,
 *  `colorSpaceWgsl.ts`); the display moves a level `L` by that share times the lesser of
 *  `STEEPEST · (L + HIDDEN_LEVELS)` and `MOST_LEVELS`, and its rounding moves a difference to its
 *  ceiling at most. A step under the display step a history's residue allows it (`RESIDUE_STEP`)
 *  keeps the history within it: none past the residue — half floats' everywhere (a tenth of a level
 *  at most), the 11-11-10 floats' blue under 18 levels. */
export function storeSteps(bits: number) {
  const share = 0.5 ** bits
  return Uint8Array.from({ length: LEVELS + 1 }, (_, level) => {
    const moved = share * Math.min(STEEPEST * (level + HIDDEN_LEVELS), MOST_LEVELS)
    return moved > RESIDUE_STEP ? Math.ceil(moved) : 0
  })
}

/** The standard deviations of a block's mean its levels keep from what is own to its pixels: four —
 *  were that Gaussian, a block past by it once in some 16 000. */
const SIGMAS = 4

/** The fewest levels a block's mean is read to: a display step, under which a history counts what
 *  it held as forgotten (`DISPLAY_STEPS`) — a light apart by less over a block shows on it only as
 *  single levels its dither scatters. Read where the residue is none: a pass that keeps no history,
 *  read against images dithered apart. */
const STEP_LEVELS = levelsHeld(1 / DISPLAY_STEPS)

/**
 * The side of the block a reading reads round each pixel (b), odd: the mean of n pixels each moved
 * by two terms of its own — zero-mean, drawn pixel by pixel: the store's rounding by its pixel's
 * draw (`frameRandom`), at most `store` levels, the dither by its pixel's hash, at most `dither` —
 * has a standard deviation of at most √(store² + dither²)/√n; a block is read where half its pixels
 * are, n ≥ side²/2; so a side of √2 · SIGMAS · √(store² + dither²) / `levels` holds that deviation
 * to 1/SIGMAS of the levels its mean is read to. None where nothing is own to the pixels: each
 * pixel is then held to the residue itself, which no mean of them passes.
 */
export function blockSide(store: number, dither: number, levels: number) {
  const spread = length2(store, dither)
  if (spread === 0) return 0
  return 2 * ceilDiv((Math.SQRT2 * SIGMAS * spread) / levels - 1, 2) + 1
}

/** How a reading holds a moved world's image against what it reads it against (`toleranceOf`). */
export interface Tolerance {
  /** The histories' residue, levels (`residueLevels`). */
  readonly residue: number
  /** The display's dither between the two images, levels (`DITHER_LEVELS`), none where both draw
   *  it at one index. */
  readonly dither: number
  /** The mantissa bits of each channel of the store a history of the image rounds it into; none
   *  where none does. */
  readonly bits: readonly number[] | null
  /** (a) What each channel of a pixel may differ by, by the larger of its two levels: a table a
   *  channel, 256 levels each. */
  readonly pixel: readonly Uint8Array[]
  /** (b) The levels a block's signed mean of a channel may not pass, and the block's side; none read
   *  where its side is 0. */
  readonly block: { readonly levels: number; readonly side: number }
}

/** The tolerance of a reading to the histories' `residue`, the display's `dither` between its two
 *  images, and the rounding of a store of `bits` (none: no store rounds the image). A block's mean
 *  is read to the residue, a display step at least (`STEP_LEVELS`), on a side from the most each
 *  term own to a pixel moves it: the coarsest channel's step, the dither (`blockSide`). */
export function toleranceOf(
  residue: number,
  dither: number,
  bits: readonly number[] | null,
): Tolerance {
  const steps = bits?.map(storeSteps) ?? null
  const pixel = [0, 1, 2].map((c) =>
    Uint8Array.from(
      { length: LEVELS + 1 },
      (_, level) => residue + dither + (steps?.[c]![level] ?? 0),
    ),
  )
  const coarsest = steps ? maxOf(steps.map((table) => maxOf(table))) : 0
  const levels = Math.max(residue, STEP_LEVELS)
  return {
    residue,
    dither,
    bits,
    pixel,
    block: { levels, side: blockSide(coarsest, dither, levels) },
  }
}

/** What a reading says of its tolerance: all but the tables. */
export const toleranceWords = ({ residue, dither, bits, block }: Tolerance) => ({
  residue,
  dither,
  bits,
  block,
})

/** Whether a channel of the pixel at byte `i` of `live` passes what `tolerance` lets it differ from
 *  `against`'s by, at the larger of its two levels (a). */
export function pixelPast({ pixel }: Tolerance, live: Uint8Array, against: Uint8Array, i: number) {
  for (let c = 0; c < 3; c++) {
    const a = live[i + c]!,
      b = against[i + c]!
    if (Math.abs(a - b) > pixel[c]![Math.max(a, b)]!) return true
  }
  return false
}
