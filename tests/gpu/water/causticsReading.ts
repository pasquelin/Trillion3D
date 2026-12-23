// What the images of the caustics' proof say (`caustics.gpu.ts`): the light of each pixel with the pattern against the same
// instant without it. The floor's shadow is looked for first, beside the beam that casts it: a sun drawn without its shadow
// has no mask to lay the pattern in, and an image without either would else read as a pattern that failed.
import { srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import type { Image } from '../world/appendProof.ts'

/** An image of the pool and what drew it: its shadows' quality level, the images that projected the sun's shadows, and the
 *  windows of the pattern's map drawn. */
export interface Shot {
  image: Image
  shadows: string
  projected: number
  laid: number
}

/** What the floor's mean light may move by. */
const MEAN_TOLERANCE = 0.05
/** What a pixel's light must move by, on the root mean square, to be the pool's pattern. The refracted rays of these waves,
 *  traced to the floor two metres down on a 16 mm grid, give 0.42 to 0.45 over the open floor, and about 0.36 over the image, which
 *  the beam and the water's edge take a part of. A map of the light, blurred by its texels, keeps most of it: seven tenths. */
const PATTERN = 0.25
/** Shares of the image's width between which the beam's shadow falls on the floor beside it: the moving water bends it, so it is
 *  looked for over all of them, in the darkest tenth of their pixels. */
const BESIDE = [0.5, 0.69] as const
const DARKEST = 0.1

/** The linear light of each pixel of `image`, from its green channel. */
const lightOf = ({ body }: Image) =>
  Float64Array.from({ length: body.length / 4 }, (_, k) => srgbToLinear(body[k * 4 + 1]! / 255))

const mean = (values: ArrayLike<number>) => {
  let sum = 0
  for (let k = 0; k < values.length; k++) sum += values[k]!
  return sum / values.length
}

/** The root mean square of `a` against `b`. */
const apart = (a: Float64Array, b: (k: number) => number) =>
  Math.sqrt(mean(a.map((value, k) => (value - b(k)) ** 2)))

/** The ranks of the pixels between two shares of the width, in the middle half of the height. */
function strip({ w, h }: Image, [left, right]: readonly [number, number]) {
  const ranks: number[] = []
  for (let y = h >> 2; y < h - (h >> 2); y++)
    for (let x = Math.ceil(left * w); x < right * w; x++) ranks.push(y * w + x)
  return ranks
}

/** What each instant reads: with the pattern (`laid`) against without. */
export function readInstants(instants: readonly { without: Shot; laid: Shot }[]) {
  let previous: Float64Array | undefined
  return instants.map(({ without, laid }) => {
    const from = lightOf(without.image),
      to = lightOf(laid.image)
    const lit = mean(from) / 2
    const shares = to.map((value, k) => (from[k]! > lit ? value / from[k]! : 1))
    const beside = strip(without.image, BESIDE).sort((a, b) => from[a]! - from[b]!),
      shadowed = beside.slice(0, Math.ceil(beside.length * DARKEST)),
      open = strip(without.image, [0.05, 0.3])
    const moved = previous
    previous = shares
    return {
      shadows: laid.shadows,
      projected: laid.projected,
      laid: laid.laid,
      laidWithout: without.laid,
      /** The light of the floor in the beam's shadow over the open floor's. */
      shadow: mean(shadowed.map((k) => from[k]!)) / mean(open.map((k) => from[k]!)),
      shadowMoved: maxOf(
        shadowed.filter((k) => from[k]! < lit / 50).map((k) => Math.abs(to[k]! - from[k]!)),
      ),
      mean: mean(to) / mean(from),
      pattern: apart(shares, () => 1),
      moved: moved ? apart(shares, (k) => moved[k]!) : null,
    }
  })
}

/** What the readings fail, one line each, the first cause first; none where they hold. */
export function failuresOf(readings: ReturnType<typeof readInstants>) {
  return readings.flatMap((r, k) => {
    const at = `instant ${k}:`
    if (!(r.shadow < 0.5))
      return [
        `${at} no sun shadow on the floor (${r.shadow} of the light; level ${r.shadows}, ${r.projected} projections)`,
      ]
    if (!r.laid) return [`${at} no image laid the pattern, of ${r.projected} projections`]
    const failures: string[] = []
    const hold = (kept: boolean, what: string) => void (kept || failures.push(`${at} ${what}`))
    hold(r.laidWithout === 0, `${r.laidWithout} images laid a pattern while it was off`)
    hold(r.pattern > PATTERN, `no pattern on the floor (${r.pattern}), laid ${r.laid} times`)
    hold(Math.abs(r.mean - 1) < MEAN_TOLERANCE, `the mean light moved (${r.mean})`)
    hold(r.moved === null || r.moved > PATTERN, `the pattern stood still (${r.moved})`)
    hold(r.shadowMoved < 0.02, `the shadow took light (${r.shadowMoved})`)
    return failures
  })
}
