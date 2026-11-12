// What the glass proof prints of B alone's reflection beside its claim (`glass.gpu.ts`, `frontReading`): B's pixels that see the
// floor, split by what their ray meets — B's base at its foot (a short ray), the floor past it (a long, grazing one), and the floor in
// the image's outer band, where the screen answers a hit by chance (`reflectionHitVignette`) —, and for each the trace's radiance
// against the light the image shows there. In the proof's scene every ray the screen leaves unanswered is black (no field: the far
// trace never starts, `reflectionDistantStart`; no sky light), so a class whose `ratio` stands far under the others' names the rays
// the trace loses, and its `dark` share says whether it loses them whole or in part of the images it accumulates.
// Beside it, where on a front surface the trace leaves its pixels dark (`darkPattern`): which rule leaves them.
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { srgbToLinear } from '../../../packages/math/src/color/color.ts'

/** The image's outer band, in device coordinates, where a screen hit is answered by chance (`screenEdgeVignette`: past 0.8). */
const EDGE = 0.8
/** A traced radiance under a tenth of the floor's light (0.2 linear): left dark. */
const DARK = 0.02

/** A pixel's channels in an image, the mean of the `2 · soft + 1` square around it (`glass.gpu.ts`'s `readersOf`). */
type Pixel = (image: number[], p: number, soft?: number) => number[]
/** A pixel's traced radiance (`glass.gpu.ts`'s `tracedAt`). */
type Traced = (rgb: number[], p: number) => number[]

/** The class of a pair whose ray meets the pixel `h` of `image` of `size`: the outer band, B's base (green), or the floor. */
function classOf(image: number[], h: number, size: [number, number], pixel: Pixel) {
  const x = ((h % size[0]) + 0.5) / size[0],
    y = (Math.floor(h / size[0]) + 0.5) / size[1]
  if (maxOf([Math.abs(x * 2 - 1), Math.abs(y * 2 - 1)]) > EDGE) return 'edge'
  const [r, g, b] = pixel(image, h, 1)
  return g > r + 20 && g > b + 20 ? 'base' : 'floor'
}

/** How far inside the surface (`inside`: the pixels its front layer wrote reflecting) the pixel (x, y) of an image of `size` lies:
 *  1 at its silhouette (a pixel next to it is not the surface, or off the image), 2 the ring within, 3 deeper. */
function ringOf(x: number, y: number, size: [number, number], inside: (p: number) => boolean) {
  for (let ring = 1; ring <= 2; ring++)
    for (let v = -ring; v <= ring; v++)
      for (let u = -ring; u <= ring; u++) {
        const [i, j] = [x + u, y + v]
        if (i < 0 || j < 0 || i >= size[0] || j >= size[1] || !inside(j * size[0] + i)) return ring
      }
  return 3
}

/**
 * Where the trace leaves a front surface dark (traced under `DARK`) among the pixels of `pairs` (`rgb`, the layer's traced radiance):
 * the share dark, by the pixel's place in its 2 × 2 block (`parity`: x even y even, x odd, y odd, both odd) and by its depth inside the
 * surface (`border`: `ringOf` 1, 2, 3) — dark pixels on one place of the block say a rule of the half-resolution grids or the reuse's
 * disc, on the silhouette a rule at the surface's edge (the resolve's or the filter's neighbours), spread evenly a per-pixel refusal.
 */
export function darkPattern(
  pairs: [number, number][],
  rgb: number[],
  inside: (p: number) => boolean,
  size: [number, number],
  tracedAt: Traced,
) {
  const parity = [0, 1, 2, 3].map(() => [0, 0]),
    border = [1, 2, 3].map(() => [0, 0])
  for (const [p] of pairs) {
    const [x, y] = [p % size[0], Math.floor(p / size[0])]
    const dark = maxOf(tracedAt(rgb, p)) < DARK ? 1 : 0
    for (const bin of [parity[(x % 2) + 2 * (y % 2)], border[ringOf(x, y, size, inside) - 1]]) {
      bin[0] += dark
      bin[1]++
    }
  }
  const shares = (bins: number[][]) => bins.map(([dark, all]) => (all ? dark / all : null))
  const dark = parity.reduce((sum, [d]) => sum + d, 0) / Math.max(pairs.length, 1)
  return { dark, parity: shares(parity), border: shares(border) }
}

/** B alone's pairs (`seesFloor`) by class: how many, the trace's mean radiance at B (`traced`, the channels' mean), the image's
 *  linear light where the ray meets (`shown`, its display levels decoded as sRGB), their ratio, and the share left dark. */
export function aloneSplit(
  pairs: [number, number][],
  [rgb, image]: [number[], number[]],
  size: [number, number],
  { pixel, tracedAt }: { pixel: Pixel; tracedAt: Traced },
) {
  const classes = new Map<string, { traced: number[]; shown: number[]; dark: number }>()
  for (const [p, h] of pairs) {
    const name = classOf(image, h, size, pixel)
    const into = classes.get(name) ?? { traced: [], shown: [], dark: 0 }
    classes.set(name, into)
    const traced = tracedAt(rgb, p)
    into.traced.push(mean(traced))
    into.shown.push(mean(pixel(image, h, 1).map((level) => srgbToLinear(level / 255))))
    if (maxOf(traced) < DARK) into.dark++
  }
  return Object.fromEntries(
    [...classes].map(([name, { traced, shown, dark }]) => [
      name,
      {
        pairs: traced.length,
        traced: mean(traced),
        shown: mean(shown),
        ratio: mean(traced) / (mean(shown) || 1),
        dark: dark / traced.length,
      },
    ]),
  )
}
