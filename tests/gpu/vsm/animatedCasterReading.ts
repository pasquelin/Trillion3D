// What the animated caster page reads out of its images (`animatedCasterPage.ts`): the pixels a moved
// lamp's image differs on from the image of a lamp set at its pose, where they lie, and what the hold
// of each world drew for after the motion.
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { luminance } from '../../../packages/math/src/color/luminance.fixture.ts'
import type { WhyWindow } from '../../../packages/sdk-browser/src/diagnostic/why/types.ts'
import { channelDifference, locateDiffering } from '../../kit/device/differingPixels.ts'
import type { Pose } from './animatedCasterLamp.ts'

/** A channel difference of up to this many levels is no difference: the images are 8-bit. */
const TOLERANCE = 3
/** The differing pixels a reading keeps the colours of. */
const SAMPLES = 6

/** An image and the width of its rows. */
export type Image = { pixels: Uint8Array; width: number }

/** The ways the lamp reaches its final pose that the reading compares with the lamp set there. */
export type Way = 'mixer' | 'script' | 'jump'
export const WAYS: readonly Way[] = ['mixer', 'script', 'jump']

/** Pixels of an image that differ from the reference by more than `TOLERANCE` levels in a channel, and the greatest
 *  channel difference. */
export type Against = { differing: number; maxChannelError: number }

/** Where an image differs from the reference: the differing pixels it draws darker and brighter, the box holding them
 *  (first column and row, last column and row), and a few of them with both colours. Rows count from the image's
 *  bottom, as the capture lays them (`captureImage`, bottom row first): row `y` is `height - 1 - y` from the top. */
export type Where = {
  darker: number
  brighter: number
  box: [number, number, number, number] | null
  samples: { x: number; y: number; moved: number[]; fresh: number[] }[]
}

/** What the hold of a world drew for once its motion was over (`world.diagnostic.why`), the main view's: its images by
 *  verdict, the work unsettled and the terms that drew a quiet view, each summed over the images, and the reason the last
 *  image drawn was drawn by — the part of the engine the view was held after. */
type Tail = {
  verdicts: Record<string, number>
  reasons: Record<string, number>
  terms: Record<string, number>
  last: string | null
}

/** One world of a way or of the fresh lamp: the image read once its view held, what the hold drew for (`Tail`), and, where
 *  the world drew on past its hold, the image read once it held again (`late`). */
export type Case = { image: Image; tail: Tail; late?: Image }

/** The worlds of one play: each way's, the fresh lamp's, a second fresh lamp's where the worlds draw on past their hold. */
export type Played = { trajectory: Pose[]; cases: Partial<Record<Way | 'fresh' | 'fresh2', Case>> }

/** A way played under one cut (`CUTS`) against its own fresh lamp: how many pixels differ and where. */
type Located = Against & Where
/** The ways a cut replayed — the mixer, and each other way that differed in the first play —, each located. */
export type CutReading = Partial<Record<Way, Located>>

/** The ways replayed and the fresh lamp each drawn on past their hold and held again: a second fresh lamp against the
 *  first (the floor two worlds of one history differ by), each way against the fresh lamp at the hold (`held`) and after
 *  (`after`), and how far the mixer's and the fresh lamp's images moved past their own hold. */
export type Late = {
  freshAgainstFresh: Against
  held: Partial<Record<Way, number>>
  after: Partial<Record<Way, Against>>
  mixerMoved: Against
  freshMoved: Against
}

export type Reading = {
  errors: string[]
  /** The pose the clip stopped on, which the other ways and the fresh lamp take. */
  finalPose: Pose
  /** The first and the middle pose of the motion: the clip moved. */
  firstPose: Pose
  midPose: Pose
  /** Each way against the fresh lamp's image. */
  against: Record<Way, Against>
  drawn: Record<Way | 'fresh', number>
  /** What the hold of each world drew for after the motion. */
  tails: Partial<Record<Way | 'fresh', Tail>>
  /** Read where a way differs (`animatedCasterResidue.ts`): the mixer's image against the script's, where each way
   *  differs, the ways replayed (the mixer, and each other way that differed), drawn on past their hold, and with one
   *  part of the engine cut. */
  residue?: {
    mixerAgainstScript: Against
    where: Partial<Record<Way, Where>>
    replayed: Way[]
    late: Late | string
    cuts: Record<string, CutReading | string>
  }
}

/** Counts the pixels of `image` that differ from `reference` by more than `TOLERANCE` levels. */
export function against(image: Uint8Array, reference: Uint8Array): Against {
  const { maxChannelError } = compareImages(image, reference, { alpha: false })
  let differing = 0
  for (let i = 0; i < image.length; i += 4)
    if (channelDifference(image, reference, i) > TOLERANCE) differing++
  return { differing, maxChannelError }
}

/** Where `image` differs from `reference` by more than `TOLERANCE` levels: darker or brighter, the box, `samples` of them. */
export function whereDiffers(image: Image, reference: Uint8Array, samples = SAMPLES): Where {
  const found: Where = { darker: 0, brighter: 0, box: null, samples: [] }
  const { pixels, width } = image
  const rgb = (of: Uint8Array, i: number) => [of[i], of[i + 1], of[i + 2]]
  found.box = locateDiffering(pixels, reference, width, TOLERANCE, (i, x, y, rank) => {
    const dark =
      luminance(pixels[i], pixels[i + 1], pixels[i + 2]) <
      luminance(reference[i], reference[i + 1], reference[i + 2])
    if (dark) found.darker++
    else found.brighter++
    // Every few-th pixel found, so that the samples spread over the pixels.
    if (found.samples.length < samples && rank % 40 === 0)
      found.samples.push({ x, y, moved: rgb(pixels, i), fresh: rgb(reference, i) })
  })
  return found
}

/** How many pixels of `image` differ from `reference` and where, with no samples: a cut's reading. */
export const located = (image: Image, reference: Uint8Array): Located => ({
  ...against(image.pixels, reference),
  ...whereDiffers(image, reference, 0),
})

/** The tail of a world's hold from the window of a why reader opened once its motion was over (`Tail`). */
export function tailOf(window: WhyWindow | null): Tail {
  const main = window?.counts.main
  const drawn = window?.images.filter((image) => image.role === 'main' && image.because !== null)
  return {
    verdicts: main?.verdicts ?? {},
    reasons: main?.reasons ?? {},
    terms: main?.terms ?? {},
    last: drawn?.at(-1)?.because ?? null,
  }
}
