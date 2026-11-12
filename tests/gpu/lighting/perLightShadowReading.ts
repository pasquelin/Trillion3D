// What the per-light shadow page reads out of its images (`perLightShadowPage.ts`): the reading's shape, the timeline of each world, and the counts of pixels that differ.
import { luminance } from '../../../packages/math/src/color/luminance.fixture.ts'

/** How a world's timeline ran before its capture: the images it drew (a held frame draws none) and the image the GPU timings last described. */
export type Timeline = {
  drawn: number
  /** The calls of `render()` (0-based) the engine held instead of drawing: a held call still advances the engine's frame number. */
  held: number[]
  /** The last call that drew: the image captured is that one's, its noise the frame number of that call. */
  lastDrawn: number
  lastTimedImage: number | null
  width: number
}

/** A pixel of the images and its colour in each. */
type Sample = { x: number; y: number; onePass: number[]; perLight: number[]; open: number[] }

export type Reading = {
  errors: string[]
  /** Pixels the shadow darkens by more than `DARKENED_LEVELS` of luminance, in each path. */
  darkened: { onePass: number; perLight: number }
  /** The pixels one path's shadow darkens and the other leaves lit (`darkenedApartOf`): their count and the first `SAMPLES` with the
   *  three images' colours. */
  darkenedApart: { count: number; samples: Sample[] }
  /** The one-pass image against the per-light one: differing pixels and the greatest channel difference. */
  against: { differing: number; maxChannelError: number }
  /** Where the two images differ: pixels the per-light one draws darker and brighter, and the pixels that differ where neither
   *  image is darkened by the shadow (the light's term itself, not its edge), with the greatest channel difference among them. */
  where: { darker: number; brighter: number; outsideShadow: number; outsideMaxChannelError: number }
  /** Two fresh worlds of the one-pass configuration against each other: what the frames' own noise puts between two images that
   *  differ in no setting, which no path can be asked to beat. */
  sameConfiguration: { differing: number; maxChannelError: number }
  /** The pixels the two paths differ on by more than the noise of the world itself (`NOISE_LEVELS`): their count, their bounding box, how many lie
   *  in the shadow (darkened by it in either image) and how many in the light's lit cone (`open` brighter than the ambient floor), and
   *  `SAMPLES` of them with the three images' colours. */
  beyondNoise: {
    count: number
    box: [number, number, number, number] | null
    inShadow: number
    inCone: number
    samples: Sample[]
  }
  /** Each world's timeline before its capture: a different count of drawn images is a different phase of every frame-driven noise. */
  timelines: { open: Timeline; onePass: Timeline; perLight: Timeline; again: Timeline }
  /** The per-light configuration drawn a second time, after the first compiled its programs: that second world against the one-pass
   *  image, and against the first per-light world, with its timeline. */
  warmPerLight: {
    againstOnePass: { differing: number; maxChannelError: number }
    againstFirst: { differing: number; maxChannelError: number }
    timeline: Timeline
  }
  /** The one-pass configuration twice with one effect left out at a time (`EFFECTS`): the pixels the two worlds still differ on, or the error that
   *  refused the setting. The effect whose count falls to 0 carries the difference between two identical worlds. */
  withoutEffect: Record<string, number | string>
  pixels: number
}

/** Levels two worlds of one configuration may differ by from the frames' own noise, and the samples a reading keeps. */
const NOISE_LEVELS = 3
const SAMPLES = 8
/** A pixel that `open` (no shadow) draws brighter than this is in the spot's cone, the hemisphere light alone drawing the rest. */
const CONE_LUMINANCE = 40

/** Levels of luminance past which the shadow darkens a pixel against `open`. */
const DARKENED_LEVELS = 40

/**
 * The share of the light's term the masks' quantisation may take off a lit pixel (`per-light-shadow.gpu.ts`, THE BOUND): the one-pass
 * mask holds a share to within 1/15 (its four bits), the per-light one to within 1/255 (its root in eight). The light's term is part of
 * the open pixel, and the display curve, concave over the spot's lit cone where a shadow darkens a pixel past `DARKENED_LEVELS`, shows a
 * loss of that share of the light as no more than that share of the pixel's level: a path that darkens a pixel by no more leaves it lit.
 */
const QUANTISED_SHARE = 1 / 15 + 1 / 255

/** How many levels of luminance the pixel at byte `i` of `image` is darker than in `open`. */
const darkeningAt = (image: Uint8Array, open: Uint8Array, i: number) =>
  luminance(open[i], open[i + 1], open[i + 2]) - luminance(image[i], image[i + 1], image[i + 2])

/** Whether the shadow darkens the pixel at byte `i` of `image` by more than `DARKENED_LEVELS` of luminance against `open`. */
const darkenedAt = (image: Uint8Array, open: Uint8Array, i: number) =>
  darkeningAt(image, open, i) > DARKENED_LEVELS

/** Whether `image` leaves the pixel at byte `i` lit: darker than in `open` by no more than the masks' quantisation (`QUANTISED_SHARE`). */
const litAt = (image: Uint8Array, open: Uint8Array, i: number) =>
  darkeningAt(image, open, i) <= QUANTISED_SHARE * luminance(open[i], open[i + 1], open[i + 2])

const rgb = (image: Uint8Array, i: number) => [image[i], image[i + 1], image[i + 2]]

/** The pixel at byte `i` of images `width` pixels to a row, with its colour in each. */
const sampleAt = (
  i: number,
  width: number,
  onePass: Uint8Array,
  perLight: Uint8Array,
  open: Uint8Array,
): Sample => ({
  x: (i / 4) % width,
  y: Math.floor(i / 4 / width),
  onePass: rgb(onePass, i),
  perLight: rgb(perLight, i),
  open: rgb(open, i),
})

export const darkenedBy = (shadowed: Uint8Array, open: Uint8Array) => {
  let n = 0
  for (let i = 0; i < open.length; i += 4) if (darkenedAt(shadowed, open, i)) n++
  return n
}

/** The pixels one of `onePass` and `perLight` darkens (`darkenedAt`) and the other leaves lit (`litAt`), `width` pixels to a row: a
 *  pixel both darken, by amounts on either side of `DARKENED_LEVELS`, is in neither path's shadow alone. */
export const darkenedApartOf = (
  onePass: Uint8Array,
  perLight: Uint8Array,
  open: Uint8Array,
  width: number,
): Reading['darkenedApart'] => {
  const found: Reading['darkenedApart'] = { count: 0, samples: [] }
  const apart = (dark: Uint8Array, lit: Uint8Array, i: number) =>
    darkenedAt(dark, open, i) && litAt(lit, open, i)
  for (let i = 0; i < open.length; i += 4) {
    if (!apart(onePass, perLight, i) && !apart(perLight, onePass, i)) continue
    found.count++
    if (found.samples.length < SAMPLES)
      found.samples.push(sampleAt(i, width, onePass, perLight, open))
  }
  return found
}

/** The differences of `perLight` from `onePass`, by sign and by whether the shadow darkens the pixel in either (against `open`). */
export const whereTheyDiffer = (onePass: Uint8Array, perLight: Uint8Array, open: Uint8Array) => {
  const where = { darker: 0, brighter: 0, outsideShadow: 0, outsideMaxChannelError: 0 }
  const shadowed = (image: Uint8Array, i: number) => darkenedAt(image, open, i)
  for (let i = 0; i < onePass.length; i += 4) {
    const dr = perLight[i] - onePass[i],
      dg = perLight[i + 1] - onePass[i + 1],
      db = perLight[i + 2] - onePass[i + 2]
    const most = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db))
    if (!most) continue
    if (dr + dg + db < 0) where.darker++
    else where.brighter++
    if (!shadowed(onePass, i) && !shadowed(perLight, i)) {
      where.outsideShadow++
      where.outsideMaxChannelError = Math.max(where.outsideMaxChannelError, most)
    }
  }
  return where
}

/** The pixels where `perLight` is more than `NOISE_LEVELS` from `onePass`, `width` pixels to a row. */
export const beyondNoiseOf = (
  onePass: Uint8Array,
  perLight: Uint8Array,
  open: Uint8Array,
  width: number,
): Reading['beyondNoise'] => {
  const found: Reading['beyondNoise'] = { count: 0, box: null, inShadow: 0, inCone: 0, samples: [] }
  const darkened = (image: Uint8Array, i: number) => darkenedAt(image, open, i)
  for (let i = 0; i < onePass.length; i += 4) {
    const most = Math.max(
      Math.abs(perLight[i] - onePass[i]),
      Math.abs(perLight[i + 1] - onePass[i + 1]),
      Math.abs(perLight[i + 2] - onePass[i + 2]),
    )
    if (most <= NOISE_LEVELS) continue
    const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)]
    found.count++
    const box = (found.box ??= [x, y, x, y])
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], y)
    box[2] = Math.max(box[2], x)
    box[3] = Math.max(box[3], y)
    if (darkened(onePass, i) || darkened(perLight, i)) found.inShadow++
    if (luminance(open[i], open[i + 1], open[i + 2]) > CONE_LUMINANCE) found.inCone++
    // Every few-th pixel found, so that the samples spread over the pixels rather than sit at the first row.
    if (found.samples.length < SAMPLES && found.count % 50 === 1)
      found.samples.push(sampleAt(i, width, onePass, perLight, open))
  }
  return found
}
