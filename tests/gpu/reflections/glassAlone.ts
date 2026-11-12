// What the glass proof prints of B alone's reflection beside its claim (`glass.gpu.ts`, `frontReading`): B's pixels that see the
// floor, split by what their ray meets — B's base at its foot (a short ray), the floor past it (a long, grazing one), and the floor in
// the image's outer band, where the screen answers a hit by chance (`reflectionHitVignette`) —, and for each the trace's radiance
// against the light the image shows there. In the proof's scene every ray the screen leaves unanswered is black (no field: the far
// trace never starts, `reflectionDistantStart`; no sky light), so a class whose `ratio` stands far under the others' names the rays
// the trace loses, and its `dark` share says whether it loses them whole or in part of the images it accumulates.
// Beside it, where on a front surface the trace leaves its pixels dark (`darkPattern`): which rule leaves them.
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import { srgbToLinear } from '../../../packages/math/src/color/color.ts'

/** The image's outer band, in device coordinates, where a screen hit is answered by chance (`screenEdgeVignette`: past 0.8). */
const EDGE = 0.8
/** A traced radiance under a tenth of the floor's light (0.2 linear): left dark. */
const DARK = 0.02

/** The share of the variance of `y` that `a·u + b·v + c` explains, by least squares (R²): the fit `alone`'s claim reads. */
export function explained(y: number[], u: number[], v: number[]) {
  const rows = y.map((_, k) => [u[k], v[k], 1])
  const normal = [0, 1, 2].map((i) =>
    [0, 1, 2].map((j) => rows.reduce((s, r) => s + r[i] * r[j], 0)),
  )
  const rhs = [0, 1, 2].map((i) => rows.reduce((s, r, k) => s + r[i] * y[k], 0))
  // Gauss–Jordan on the 3 × 3 normal equations.
  for (let i = 0; i < 3; i++) {
    const pivot = normal[i][i] || 1e-12
    for (let j = 0; j < 3; j++)
      if (j !== i) {
        const f = normal[j][i] / pivot
        for (let k = 0; k < 3; k++) normal[j][k] -= f * normal[i][k]
        rhs[j] -= f * rhs[i]
      }
  }
  const [a, b, c] = rhs.map((value, i) => value / (normal[i][i] || 1e-12))
  const average = mean(y)
  let residual = 0,
    total = 0
  y.forEach((value, k) => {
    residual += (value - (a * u[k] + b * v[k] + c)) ** 2
    total += (value - average) ** 2
  })
  return 1 - residual / (total || 1)
}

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

/** The noise turns of the reflections' per-pixel noise (`NOISE_FRAMES`, viewWrite.ts). */
const TURNS = 8

/** The trace's per-pixel noise at the texel (x, y) and the image's turn (`reflectionEdgeNoise`, rayLightWgsl.ts: the interleaved
 *  gradient noise at the texel's centre), which the hit's vignette and its test against the kept depth are drawn against. */
function edgeNoise(x: number, y: number, turn: number) {
  const fract = (value: number) => value - Math.floor(value)
  const [u, v] = [x + 0.5 + turn * 47 * 0.695, y + 0.5 + turn * 17 * 0.695]
  return fract(52.9829189 * fract(u * 0.06711056 + v * 0.00583715))
}

/** A pixel of a front surface the pattern reads: its place and whether the trace left it dark. */
type Cell = { x: number; y: number; dark: number }

/** For each turn of the noise, the mean noise of the dark pixels less the lit ones': far from zero at a turn says a rule the
 *  per-pixel noise gates (the vignette refuses where the noise passes it, the depth test where a low noise narrows it). */
const noiseGap = (cells: Cell[]) =>
  Array.from({ length: TURNS }, (_, turn) => {
    const at = (dark: number) =>
      cells.filter((c) => c.dark === dark).map((c) => edgeNoise(c.x, c.y, turn))
    return mean(at(1)) - mean(at(0))
  })

/** The cells over their bounding box, a row of characters each, the top first (`#` dark, `.` lit, a space where no pair lies), and
 *  the image pixel of its first character: where on the surface the dark pixels lie. */
function mapOf(cells: Cell[]) {
  const [xs, ys] = [cells.map((c) => c.x), cells.map((c) => c.y)]
  const [x0, y0] = [minOf(xs), minOf(ys)]
  const rows = Array.from({ length: maxOf(ys) - y0 + 1 }, () =>
    Array<string>(maxOf(xs) - x0 + 1).fill(' '),
  )
  for (const c of cells) rows[c.y - y0][c.x - x0] = c.dark ? '#' : '.'
  return { at: [x0, y0], rows: rows.map((row) => row.join('')) }
}

/**
 * Where the trace leaves a front surface dark (traced under `DARK`) among the pixels of `pairs` (`rgb`, the layer's traced radiance):
 * the share dark, by the pixel's place in its 2 × 2 block (`parity`: x even y even, x odd, y odd, both odd) and by its depth inside the
 * surface (`border`: `ringOf` 1, 2, 3) — dark pixels on one place of the block say a rule of the half-resolution grids or the reuse's
 * disc, on the silhouette a rule at the surface's edge (the resolve's or the filter's neighbours), spread evenly a per-pixel refusal —,
 * the gap of their noise (`noiseGap`: a rule the noise gates) and their map (`mapOf`: where on the surface they lie).
 */
export function darkPattern(
  pairs: [number, number][],
  rgb: number[],
  inside: (p: number) => boolean,
  size: [number, number],
  tracedAt: Traced,
) {
  const parity = [0, 1, 2, 3].map(() => [0, 0]),
    border = [1, 2, 3].map(() => [0, 0]),
    cells: Cell[] = []
  for (const [p] of pairs) {
    const [x, y] = [p % size[0], Math.floor(p / size[0])]
    const dark = maxOf(tracedAt(rgb, p)) < DARK ? 1 : 0
    cells.push({ x, y, dark })
    for (const bin of [parity[(x % 2) + 2 * (y % 2)], border[ringOf(x, y, size, inside) - 1]]) {
      bin[0] += dark
      bin[1]++
    }
  }
  const shares = (bins: number[][]) => bins.map(([dark, all]) => (all ? dark / all : null))
  const dark = parity.reduce((sum, [d]) => sum + d, 0) / Math.max(pairs.length, 1)
  return {
    ...{ dark, parity: shares(parity), border: shares(border) },
    ...{ noiseGap: noiseGap(cells), map: mapOf(cells) },
  }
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
