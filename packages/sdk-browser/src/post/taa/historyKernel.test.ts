// Why a moving history holds four samples (`historySampleLaws`' moving drop): the history is read
// back by the shipped five-tap Catmull-Rom (`catmullRomTaps`), which passes a pattern at half the
// history's Nyquist frequency at 0.884 half a texel off, and that loss compounds over the images a
// moving history keeps. No kernel of four taps an axis (the five taps' or the full 4 × 4's in nine)
// passes more there without passing more than one at a lower frequency, which the history would
// compound into a sharpening: the four samples stand.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { CATMULL_ROM_TAPS_WGSL, historySampleLaws } from './historyWgsl.ts'
import { taaWindowWgsl } from './filterWeights.ts'
import { FULL_PRECISION } from './colorSpaceWgsl.ts'

type Taps = { uv: number[][]; weight: number[] }
const { catmullRomTaps } = shaderRun<{
  catmullRomTaps: (uv: number[], size: number[], inv: number[]) => Taps
}>(CATMULL_ROM_TAPS_WGSL, ['catmullRomTaps'], {})
const { taaAlignment } = shaderRun<{ taaAlignment: (d2: number) => number }>(
  taaWindowWgsl(FULL_PRECISION),
  ['taaAlignment'],
  {},
)

/** Half the Nyquist frequency: a period of four texels. */
const HALF_NYQUIST = Math.PI / 2
const SIDE = 64

/** How much of a pattern of frequency `w` (radians a texel, each axis) the shipped read keeps at
 *  `point` (texels, a texel's centre at its index plus a half): each tap a bilinear read. With
 *  `scale`, its four outer taps' weights scaled by it, the centre's taking what they give up: past
 *  one, a sharper read of the same five taps. */
function response(point: number[], w: number[], scale = 1) {
  const size = [SIDE, SIDE]
  const inv = size.map((s) => 1 / s)
  const taps = catmullRomTaps(
    point.map((p, i) => p * inv[i]),
    size,
    inv,
  )
  const { uv } = taps
  const outer = taps.weight[0] + taps.weight[1] + taps.weight[3] + taps.weight[4]
  const weight = taps.weight.map((v, k) => (k === 2 ? v + (1 - scale) * outer : v * scale))
  let re = 0,
    im = 0
  uv.forEach((tap, k) => {
    const [x, y] = tap.map((t, i) => t * size[i] - 0.5)
    const [x0, y0] = [Math.floor(x), Math.floor(y)]
    for (const [dx, wx] of [
      [0, 1 - (x - x0)],
      [1, x - x0],
    ])
      for (const [dy, wy] of [
        [0, 1 - (y - y0)],
        [1, y - y0],
      ]) {
        const phase = w[0] * (x0 + dx + 0.5 - point[0]) + w[1] * (y0 + dy + 0.5 - point[1])
        re += weight[k] * wx * wy * Math.cos(phase)
        im += weight[k] * wx * wy * Math.sin(phase)
      }
  })
  return Math.hypot(re, im)
}

/** The shipped read half a texel off along an axis and on the diagonal, at half Nyquist. */
const AXIS = response([32, 32.5], [HALF_NYQUIST, 0])
const DIAGONAL = response([32, 32], [HALF_NYQUIST, HALF_NYQUIST])

test('the history read passes 0.884 of half Nyquist half a texel off on an axis, its square on the diagonal, and keeps a still history whole', () => {
  // The one-axis Catmull-Rom: 2 · (9/16 + 1/16) · cos(π/4).
  assert.ok(Math.abs(AXIS - 1.25 * Math.SQRT1_2) < 1e-6, `${AXIS}`)
  // The five taps fold the corners into the cross: on the diagonal they read what the separable
  // 4 × 4 reads, the axis' response squared.
  assert.ok(Math.abs(DIAGONAL - AXIS * AXIS) < 1e-6, `${DIAGONAL}`)
  // A texel's centre is read as itself, whatever the frequency.
  assert.ok(Math.abs(response([32.5, 32.5], [HALF_NYQUIST, HALF_NYQUIST]) - 1) < 1e-9)
})

/** The shipped read half a texel off along an axis, its outer taps scaled by `scale`: what it
 *  keeps of the frequency `w`, and the most it keeps of any. Along that axis the five taps are a
 *  kernel of four, its outer taps at `−scale/16`. */
const alongAxis = (w: number, scale: number) => response([32, 32.5], [w, 0], scale)
const mostGain = (scale: number) =>
  maxOf(Array.from({ length: 1001 }, (_, k) => alongAxis((Math.PI * k) / 1000, scale)))

test('no sharper read of the five taps passes more of half Nyquist without passing more than one below it', () => {
  // The shipped read keeps one at most: a history read again and again never sharpens.
  assert.ok(mostGain(1) <= 1 + 1e-9, `${mostGain(1)}`)
  for (let k = 0; k <= 64; k++) {
    const scale = k / 20
    if (alongAxis(HALF_NYQUIST, scale) > AXIS + 1e-9)
      assert.ok(mostGain(scale) > 1 + 1e-6, `scale ${scale}: ${alongAxis(HALF_NYQUIST, scale)}`)
  }
  // The 0.95 asked takes outer taps 1.374 times the shipped (`e` = 0.086), whose gain reaches
  // 1.0175 near a period of seven texels.
  const asked = (16 * (0.95 - Math.SQRT1_2)) / (2 * Math.SQRT2)
  assert.ok(Math.abs(alongAxis(HALF_NYQUIST, asked) - 0.95) < 1e-6)
  assert.ok(Math.abs(mostGain(asked) - 1.0175) < 0.0005, `${mostGain(asked)}`)
})

/** The image's weight in a refining history at the display's size, its mean over where its render
 *  texel's sample falls: `taaAlignment(d²·ratio²)/16`, at the ratio 1.76 of the measured page. */
function imageWeight(ratio = 2634 / 1497, steps = 200) {
  let sum = 0
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < steps; j++) {
      const [x, y] = [(i + 0.5) / steps - 0.5, (j + 0.5) / steps - 0.5]
      sum += taaAlignment((x * x + y * y) * ratio * ratio)
    }
  return sum / (steps * steps) / 16
}

/** The steady response of a history of `samples` (of a display pixel) to a pattern each image's
 *  resample passes at `h`, the image's weight `c` each image: `s / (1 − (1 − s)·h)`. */
const steady = (samples: number, h: number, c: number) => {
  const s = c / (c + Math.min(samples / 16, 1 - c))
  return s / (1 - (1 - s) * h)
}

test('the four samples of a moving history keep 0.43 of half Nyquist where sixteen would keep 0.16', () => {
  const laws = historySampleLaws(1)
  assert.equal((1 - laws.movingDrop) / laws.hysteresis, 4, 'the moving history holds four samples')
  const c = imageWeight()
  // 0.353 of a whole sample a display pixel an image: the validity's rise the pictures measured.
  assert.ok(Math.abs(c * 16 - 0.353) < 0.002, `${c * 16}`)
  // Sixteen resamples alone: 0.139 on an axis, 0.019 on the diagonal.
  assert.ok(Math.abs(AXIS ** 16 - 0.139) < 0.001, `${AXIS ** 16}`)
  assert.ok(Math.abs(DIAGONAL ** 16 - 0.0193) < 0.0005, `${DIAGONAL ** 16}`)
  // The history's steady state: the bound four samples give, against a whole history.
  assert.ok(Math.abs(steady(4, AXIS, c) - 0.431) < 0.005, `${steady(4, AXIS, c)}`)
  assert.ok(Math.abs(steady(16, AXIS, c) - 0.162) < 0.005, `${steady(16, AXIS, c)}`)
})
