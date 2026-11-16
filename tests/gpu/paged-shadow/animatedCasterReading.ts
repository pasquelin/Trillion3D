// What the animated caster page reads out of its images (`animatedCasterPage.ts`): the pixels a moved
// lamp's image differs on from the image of a lamp set at its pose, where they lie, what each world
// drew before its lamp first moved and what its hold drew for after the motion; what it reads of each
// world as its view held — the lamp's pose and matrices, its cover, its shadow mask — is
// `animatedCasterWorld.ts`'s.
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { luminance } from '../../../packages/math/src/color/luminance.fixture.ts'
import type { FrameMetrics } from '../../../packages/sdk-core/src/contracts/metrics.ts'
import type { WhyWindow } from '../../../packages/sdk-browser/src/diagnostic/why/types.ts'
import { channelDifference, locateDiffering } from '../../kit/device/differingPixels.ts'
import type { Pose } from './animatedCasterLamp.ts'
import type {
  apartOnLamp,
  atReadOf,
  MaskRead,
  masksApart,
  WorldRead,
} from './animatedCasterWorld.ts'
import type { RootsRead } from './animatedCasterRoots.ts'

/** The texels of a world's local lights' shadow mask apart from another's (`masksApart`). */
type MasksApart = ReturnType<typeof masksApart>

/** A channel difference of up to this many levels is no difference: the images are 8-bit. */
export const TOLERANCE = 3
/** The differing pixels a reading keeps the colours of. */
const SAMPLES = 6
/** The images an opening keeps of each list (`Opening`). */
const OPENING_IMAGES = 8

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

/** An image a world drew: its number in the world (`FrameMetrics.image`), then the root boxes the roots pass had derived
 *  and the placements' worlds noted moved by then, each a running total since the session began
 *  (`shadowPagedMapRootsBoxed`, `shadowPagedMapRootsNoted`; -1 where the metrics hold none). */
type Seen = [image: number, boxed: number, noted: number]

/** The images a world drew with its lamp at the pose it opened at (`rest`), then the first ones once the lamp moved
 *  (`moved`), `OPENING_IMAGES` of each at most. A lamp drawn into the room spot's pages before the roots pass derived
 *  any box is one the diff of the instances' boxes saw with none: at its first box the diff names the box it enters
 *  alone (`castDiffWgsl.ts`), and the pages of the pose it was drawn at keep it. */
type Opening = { rest: Seen[]; moved: Seen[] }

/** Follows the images `world` draws from now on (`Opening`): `move` as the lamp first moves, `read` once over. */
export function followOpening(world: {
  onFrame(hook: (frame: { metrics: FrameMetrics }) => void): () => void
}) {
  const opening: Opening = { rest: [], moved: [] }
  let into = opening.rest
  const stop = world.onFrame(({ metrics }) => {
    if (metrics.drawnBecause == null || into.length >= OPENING_IMAGES) return
    const { image, shadowPagedMapRootsBoxed: boxed, shadowPagedMapRootsNoted: noted } = metrics
    into.push([image ?? -1, boxed ?? -1, noted ?? -1])
  })
  return {
    move: () => void (into = opening.moved),
    read() {
      stop()
      return opening
    },
  }
}

/** One world of a way or of the fresh lamp: the image read once its view held, what the hold drew for (`Tail`), the world
 *  as its view held (`read`, `animatedCasterWorld.ts`), what it drew before and as its lamp first moved (`Opening`), and,
 *  where the world drew on past its hold, the image, the local lights' shadow mask and the roots read once it held again
 *  (`late`, `lateMasks`, `lateRoots`). */
export type Case = {
  image: Image
  tail: Tail
  read: WorldRead
  opening?: Opening
  late?: Image
  lateMasks?: MaskRead
  lateRoots?: RootsRead | null
}

/** The worlds of one play: each way's, the fresh lamp's, a second fresh lamp's where the worlds draw on past their hold. */
export type Played = { trajectory: Pose[]; cases: Partial<Record<Way | 'fresh' | 'fresh2', Case>> }

/** A way played under one cut (`CUTS`) against its own fresh lamp: how many pixels differ and where. */
type Located = Against & Where
/** The ways a cut replayed — the mixer, and each other way that differed in the first play —, each located, with what
 *  its world drew as its lamp first moved, the texels of its local lights' shadow mask apart from the cut's fresh
 *  lamp's (`masks`: an image apart over a mask that is not is apart by what no shadow map holds), its differing pixels
 *  on the lamp and off it (`lamp`: on it, the lamp itself is drawn otherwise), and its roots on its GPU; the cut's fresh
 *  lamp's roots beside them (`freshRoots`). */
export type CutReading = Partial<Record<Way, CutWay>> & { freshRoots?: RootsRead | null }
type CutWay = Located & {
  opening?: Opening
  masks: MasksApart
  lamp: { onLamp: number; offLamp: number }
  roots: RootsRead | null
}

/** The ways replayed and the fresh lamp each drawn on past their hold and held again: a second fresh lamp against the
 *  first (the floor two worlds of one history differ by) and where (`freshWhere`: its pixels on the lamp and off it, and
 *  the box of those off it), each way against the fresh lamp at the hold (`held`) and after (`after`), and how far the
 *  mixer's and the fresh lamp's images moved past their own hold. `masks` reads the shadow masks alike: the second fresh
 *  lamp's against the first, how far the fresh lamp's and the mixer's moved past their hold, and each way's apart from the
 *  fresh lamp's once both drew on. A fresh mask that moves is a fresh world held on a shadow it had not finished; a way's
 *  that stays apart while neither moves is a state the engine never draws again. `roots` reads each world's roots on its
 *  GPU at the hold and once it held again, and the second fresh lamp's at its hold; `openings`, what each world drew as
 *  its lamp first moved. */
export type Late = {
  freshAgainstFresh: Against
  freshWhere: ReturnType<typeof apartOnLamp>
  held: Partial<Record<Way, number>>
  after: Partial<Record<Way, Against>>
  mixerMoved: Against
  freshMoved: Against
  masks: {
    freshAgainstFresh: MasksApart
    freshMoved: MasksApart
    mixerMoved: MasksApart
    after: Partial<Record<Way, MasksApart>>
  }
  roots: Partial<Record<Way | 'fresh' | 'fresh2', HeldRoots>>
  openings: Partial<Record<Way | 'fresh', Opening>>
}
/** A world's roots on its GPU at its hold, and once it held again past it. */
type HeldRoots = { held: RootsRead | null; late?: RootsRead | null }

export type Reading = {
  errors: string[]
  /** The pose the clip stopped on, which the other ways and the fresh lamp take. */
  finalPose: Pose
  /** The first and the middle pose of the motion: the clip moved. */
  firstPose: Pose
  midPose: Pose
  /** Each way against the fresh lamp's image — all, on the lamp (either lamp covers them), off it with their box —, and
   *  the greatest channel difference (`apartOnLamp`). */
  against: Record<Way, ReturnType<typeof apartOnLamp>>
  /** The texels of each world's local lights' shadow mask apart from the fresh lamp's, word for word, with their box (row
   *  from the top): none apart, the images differ by what no shadow map holds. */
  masks: Record<Way, MasksApart>
  /** The mixer's shadow mask against the script's and the jump's: none apart, every way the lamp reached its pose by
   *  holds one shadow and the fresh lamp another — a state the lamp's place at the world's opening leaves, whatever path
   *  it took after. */
  movedMasks: { script: MasksApart; jump: MasksApart }
  /** Each world as its view held: the lamp's pose, the words of its world matrices apart from the fresh lamp's (bit for
   *  bit), the pixels it covers and the calls of `render` the hold took; the fresh lamp's matrices, a mesh each. */
  atRead: Record<Way | 'fresh', ReturnType<typeof atReadOf>> & { freshMatrices: number[][] }
  drawn: Record<Way | 'fresh', number>
  /** What the hold of each world drew for after the motion. */
  tails: Partial<Record<Way | 'fresh', Tail>>
  /** What each world drew before and as its lamp first moved. */
  openings: Partial<Record<Way | 'fresh', Opening>>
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
