// What the blended receiver's shadow proof reads of its images (`blend-shadow.gpu.ts`,
// `blendShadowPage.ts`). The slats run down the image's columns, so a column's mean is the shading's
// profile across them and its spread down the column the image's grain: a shadow placed or sized
// otherwise moves the profile; a light the shade alone lacks lowers its dark columns; another draw of
// the same rays' noise parts the pixels and leaves the profile and the grain; a noisier estimator
// raises the grain alone.
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { pixelLuminance } from './shadowScene.ts'

const BLOCK = 8

/** The farthest shift, in columns, two profiles are matched over: half the slats' period, 0.3 of the
 *  receiver across a view of about 0.83 drawn 96 pixels wide. */
const SHIFTS = 17

/** The steps a pixel's gap is counted within: two, six (the reach of the blended receiver's dither,
 *  a fifteenth of the share), twenty, and past. */
const STEPS = [2, 6, 20]

/** How the blended image differs from the opaque one, for the diagnostic line: the pixels more than
 *  two steps apart, the worst step and where it lies with both colours, the blocks of 8 x 8
 *  pixels whose means differ by more than two steps, with the worst block, and the darkest pixel
 *  of each image — a light one receiver takes in the shade and the other lacks lifts its darkest
 *  alone, a shadow drawn otherwise leaves both alike. */
export type Difference = {
  apart: number
  worst: number
  worstAt: { x: number; y: number; opaque: number[]; blend: number[] }
  blocks: number
  worstBlock: number
  darkest: { opaque: number; blend: number }
}

/** What one image holds: its mean, darkest and brightest luminance, its pixels at 0, its grain (the
 *  mean spread down its columns), its mean over the opaque image's darkest quarter of columns
 *  (`core`) and over its lightest quarter (`lit`), and its profile. */
type Tone = {
  mean: number
  darkest: number
  zeros: number
  brightest: number
  grain: number
  core: number
  lit: number
  profile: number[]
}

/** How an image departs from another: its mean less the other's; its pixels by their gap, within
 *  each of `STEPS` and past them, and those more than two steps apart (`apart`); its blocks of 8 x 8 pixels more than two steps apart and the worst;
 *  its profile against the other's — the most a column departs, the root mean square of the columns'
 *  gaps, the shift of its profile that matches the other's best and the gaps left there. */
type Pair = {
  meanGap: number
  /** The pixels more than two steps apart: where a dithered share (a fragment's own trace) parts from an undithered one. */
  apart: number
  steps: number[]
  blocks: number
  worstBlock: number
  profile: { most: number; rms: number; shift: number; rmsShifted: number }
}

/** The images read: the receiver opaque, blended, and opaque with no slats (`open`), the opaque one
 *  with its mask not denoised (`raw`, and again from another open: `rawAgain`), the blended one with
 *  no slats (`openBlend`) and with its front mask not denoised (`rawBlend`). */
type Images = Record<
  'opaque' | 'blend' | 'open' | 'raw' | 'openBlend' | 'rawBlend' | 'rawAgain',
  Uint8Array
>

/** The readings of `Images`: each image's tone, four pairs, and the blended image's black pixels —
 *  how many, the first eight's places, and the opaque and the undenoised images there. */
export type Readings = {
  tones: Record<keyof Images, Tone>
  pairs: Record<
    | 'opaque/blend'
    | 'raw/blend'
    | 'opaque/raw'
    | 'open/openBlend'
    | 'raw/rawBlend'
    | 'raw/rawAgain',
    Pair
  >
  zeros: { count: number; at: number[][]; opaque: number[]; raw: number[] }
  /** The pixels the undenoised front mask parts from the opaque one's by more than two steps (`raw/rawBlend`'s `apart`), the first
   *  sixteen: where they lie and their luminance in `raw`, `rawBlend` and `rawAgain`. */
  parted: { count: number; at: number[][]; raw: number[]; rawBlend: number[]; rawAgain: number[] }
}

const sideOf = (p: Uint8Array) => Math.round(Math.sqrt(p.length / 4))
const tenth = (v: number) => Math.round(v * 10) / 10
const meanOf = (values: readonly number[]) =>
  values.reduce((sum, v) => sum + v, 0) / Math.max(1, values.length)

/** The mean of `a` less `b` over each block of 8 x 8 pixels a whole side holds, absolute. */
function blockGaps(a: Uint8Array, b: Uint8Array) {
  const side = sideOf(a),
    across = Math.floor(side / BLOCK)
  const sums = new Float64Array(across * across)
  for (let y = 0; y < across * BLOCK; y++)
    for (let x = 0; x < across * BLOCK; x++)
      sums[Math.floor(y / BLOCK) * across + Math.floor(x / BLOCK)] +=
        pixelLuminance(a, y * side + x) - pixelLuminance(b, y * side + x)
  return Array.from(sums, (sum) => Math.abs(sum) / (BLOCK * BLOCK))
}

export function difference(a: Uint8Array, b: Uint8Array): Difference {
  const side = sideOf(a)
  let apart = 0,
    worst = 0,
    at = 0
  const darkest = { opaque: 255, blend: 255 }
  for (let i = 0; i < side * side; i++) {
    const d = Math.abs(pixelLuminance(a, i) - pixelLuminance(b, i))
    darkest.opaque = Math.min(darkest.opaque, pixelLuminance(a, i))
    darkest.blend = Math.min(darkest.blend, pixelLuminance(b, i))
    if (d > 2) apart++
    if (d > worst) [worst, at] = [d, i]
  }
  const means = blockGaps(a, b)
  return {
    apart,
    worst,
    worstAt: {
      x: at % side,
      y: Math.floor(at / side),
      opaque: Array.from(a.subarray(4 * at, 4 * at + 4)),
      blend: Array.from(b.subarray(4 * at, 4 * at + 4)),
    },
    blocks: means.filter((m) => m > 2).length,
    worstBlock: maxOf(means),
    darkest,
  }
}

/** An image's columns: the mean luminance down each, and its spread about that mean. */
function columns(p: Uint8Array) {
  const side = sideOf(p)
  const mean: number[] = [],
    spread: number[] = []
  for (let x = 0; x < side; x++) {
    let sum = 0,
      square = 0
    for (let y = 0; y < side; y++) {
      const l = pixelLuminance(p, y * side + x)
      sum += l
      square += l * l
    }
    mean.push(sum / side)
    spread.push(Math.sqrt(Math.max(0, square / side - (sum / side) ** 2)))
  }
  return { mean, spread }
}

/** The darkest and the lightest quarter of the columns of `reference`. */
function quartersOf(reference: Uint8Array) {
  const { mean } = columns(reference)
  const order = mean.map((_, x) => x).sort((u, v) => mean[u] - mean[v])
  const quarter = Math.floor(order.length / 4)
  return { dark: order.slice(0, quarter), light: order.slice(order.length - quarter) }
}

function tone(p: Uint8Array, quarters: ReturnType<typeof quartersOf>): Tone {
  const { mean, spread } = columns(p)
  let darkest = 255,
    brightest = 0,
    zeros = 0
  for (let i = 0; i < p.length / 4; i++) {
    const l = pixelLuminance(p, i)
    darkest = Math.min(darkest, l)
    brightest = Math.max(brightest, l)
    if (l === 0) zeros++
  }
  return {
    mean: tenth(meanOf(mean)),
    darkest: tenth(darkest),
    zeros,
    brightest: tenth(brightest),
    grain: tenth(meanOf(spread)),
    core: tenth(meanOf(quarters.dark.map((x) => mean[x]))),
    lit: tenth(meanOf(quarters.light.map((x) => mean[x]))),
    profile: mean.map(tenth),
  }
}

/** The root mean square of `a[x] − b[x + shift]` over the columns both hold. */
function rmsAt(a: readonly number[], b: readonly number[], shift: number) {
  let sum = 0,
    count = 0
  for (let x = Math.max(0, -shift); x < Math.min(a.length, b.length - shift); x++) {
    sum += (a[x] - b[x + shift]) ** 2
    count++
  }
  return Math.sqrt(sum / Math.max(1, count))
}

function profileMatch(a: readonly number[], b: readonly number[]) {
  let shift = 0
  for (let s = -SHIFTS; s <= SHIFTS; s++) if (rmsAt(a, b, s) < rmsAt(a, b, shift)) shift = s
  return {
    most: tenth(maxOf(a.map((v, x) => Math.abs(v - b[x])))),
    rms: tenth(rmsAt(a, b, 0)),
    shift,
    rmsShifted: tenth(rmsAt(a, b, shift)),
  }
}

/** How `b` departs from `a` (`Pair`). */
function pair(a: Uint8Array, b: Uint8Array): Pair {
  const steps = STEPS.map(() => 0).concat(0)
  let gap = 0,
    apart = 0
  for (let i = 0; i < a.length / 4; i++) {
    const d = pixelLuminance(b, i) - pixelLuminance(a, i)
    gap += d
    if (Math.abs(d) > 2) apart++
    const within = STEPS.findIndex((step) => Math.abs(d) <= step)
    steps[within < 0 ? STEPS.length : within]++
  }
  const gaps = blockGaps(a, b)
  return {
    meanGap: tenth(gap / (a.length / 4)),
    apart,
    steps,
    blocks: gaps.filter((m) => m > 2).length,
    worstBlock: tenth(maxOf(gaps)),
    profile: profileMatch(columns(a).mean, columns(b).mean),
  }
}

/** The blended image's black pixels (`Readings.zeros`). */
function zerosOf({ blend, opaque, raw }: Images): Readings['zeros'] {
  const side = sideOf(blend),
    at: number[] = []
  for (let i = 0; i < blend.length / 4; i++) if (pixelLuminance(blend, i) === 0) at.push(i)
  const first = at.slice(0, 8)
  return {
    count: at.length,
    at: first.map((i) => [i % side, Math.floor(i / side)]),
    opaque: first.map((i) => tenth(pixelLuminance(opaque, i))),
    raw: first.map((i) => tenth(pixelLuminance(raw, i))),
  }
}

/** The pixels the undenoised front mask parts from the opaque one's (`Readings.parted`). */
function partedOf({ raw, rawBlend, rawAgain }: Images): Readings['parted'] {
  const side = sideOf(raw),
    at: number[] = []
  for (let i = 0; i < raw.length / 4; i++)
    if (Math.abs(pixelLuminance(rawBlend, i) - pixelLuminance(raw, i)) > 2) at.push(i)
  const first = at.slice(0, 16)
  const of = (p: Uint8Array) => first.map((i) => tenth(pixelLuminance(p, i)))
  return {
    count: at.length,
    at: first.map((i) => [i % side, Math.floor(i / side)]),
    ...{ raw: of(raw), rawBlend: of(rawBlend), rawAgain: of(rawAgain) },
  }
}

export function readings(images: Images): Readings {
  const quarters = quartersOf(images.opaque)
  const tones = Object.fromEntries(
    Object.entries(images).map(([name, p]) => [name, tone(p, quarters)]),
  ) as Readings['tones']
  return {
    tones,
    pairs: {
      'opaque/blend': pair(images.opaque, images.blend),
      'raw/blend': pair(images.raw, images.blend),
      'opaque/raw': pair(images.opaque, images.raw),
      'open/openBlend': pair(images.open, images.openBlend),
      // Both undenoised: the opaque mask against the front layer's (#1679). Where the blended fragment read the front layer's band, its
      // pixel is the projection's own share, undithered, and the pair's first step counts it; where it traced its own, it is dithered.
      'raw/rawBlend': pair(images.raw, images.rawBlend),
      // The opaque receiver undenoised twice, two opens of one scene: what two images of the same estimator differ by — the noise
      // \`raw/rawBlend\` is read against.
      'raw/rawAgain': pair(images.raw, images.rawAgain),
    },
    zeros: zerosOf(images),
    parted: partedOf(images),
  }
}
