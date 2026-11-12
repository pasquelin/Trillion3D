// What the animated caster page reads out of its images (`animatedCasterPage.ts`): the pixels a moved
// lamp's image differs on from the image of a lamp set at its pose, and where they lie.
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { luminance } from '../../../packages/math/src/color/luminance.fixture.ts'
import type { Pose } from './animatedCasterLamp.ts'

/** A channel difference of up to this many levels is no difference: the images are 8-bit. */
export const TOLERANCE = 3
/** The differing pixels a reading keeps the colours of. */
const SAMPLES = 6

/** An image and the width of its rows. */
export type Image = { pixels: Uint8Array; width: number }

/** The ways the lamp reaches its final pose that the reading compares with the lamp set there. */
export type Way = 'mixer' | 'script' | 'jump'

/** Pixels of an image that differ from the reference by more than `TOLERANCE` levels in a channel, and the greatest
 *  channel difference. */
export type Against = { differing: number; maxChannelError: number }

/** Where an image differs from the reference: the differing pixels it draws darker and brighter, the box holding them
 *  (first column and row, last column and row), and a few of them with both colours. */
export type Where = {
  darker: number
  brighter: number
  box: [number, number, number, number] | null
  samples: { x: number; y: number; moved: number[]; fresh: number[] }[]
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
  /** Read where a way differs: the mixer's image against the script's, where each way differs, and the same
   *  differences with one part of the engine cut (`CUTS`): the part whose cut leaves none carries them. */
  residue?: {
    mixerAgainstScript: Against
    where: Partial<Record<Way, Where>>
    cuts: Record<string, Partial<Record<Way, number>> | string>
  }
}

const differs = (a: Uint8Array, b: Uint8Array, i: number) =>
  Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) >
  TOLERANCE

/** Counts the pixels of `image` that differ from `reference` by more than `TOLERANCE` levels. */
export function against(image: Uint8Array, reference: Uint8Array): Against {
  const { maxChannelError } = compareImages(image, reference, { alpha: false })
  let differing = 0
  for (let i = 0; i < image.length; i += 4) if (differs(image, reference, i)) differing++
  return { differing, maxChannelError }
}

/** Where `image` differs from `reference` by more than `TOLERANCE` levels: darker or brighter, and the box. */
export function whereDiffers(image: Image, reference: Uint8Array): Where {
  const found: Where = { darker: 0, brighter: 0, box: null, samples: [] }
  const { pixels, width } = image
  const rgb = (of: Uint8Array, i: number) => [of[i], of[i + 1], of[i + 2]]
  for (let i = 0, n = 0; i < pixels.length; i += 4) {
    if (!differs(pixels, reference, i)) continue
    const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)]
    const dark =
      luminance(pixels[i], pixels[i + 1], pixels[i + 2]) <
      luminance(reference[i], reference[i + 1], reference[i + 2])
    if (dark) found.darker++
    else found.brighter++
    const box = (found.box ??= [x, y, x, y])
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], y)
    box[2] = Math.max(box[2], x)
    box[3] = Math.max(box[3], y)
    // Every few-th pixel found, so that the samples spread over the pixels.
    if (found.samples.length < SAMPLES && n++ % 40 === 0)
      found.samples.push({ x, y, moved: rgb(pixels, i), fresh: rgb(reference, i) })
  }
  return found
}
