// Why a moving history holds four samples (`historySampleLaws`' moving drop): the history is read
// back by the shipped five-tap Catmull-Rom (`catmullRomTaps`), which passes a pattern at half the
// history's Nyquist frequency at 0.884 half a texel off, and that loss compounds over the images a
// moving history keeps. No kernel of four taps an axis (the five taps' or the full 4 × 4's in nine)
// passes more there without passing more than one at a lower frequency, which the history would
// compound into a sharpening: the four samples stand.
import test from 'node:test'
import assert from 'node:assert/strict'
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
 *  `point` (texels, a texel's centre at its index plus a half): each tap a bilinear read. */
function response(point: number[], w: number[]) {
  const size = [SIDE, SIDE]
  const inv = size.map((s) => 1 / s)
  const { uv, weight } = catmullRomTaps(
    point.map((p, i) => p * inv[i]),
    size,
    inv,
  )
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

/** A symmetric four-tap kernel half a texel off, its outer taps at `−e` (the Catmull-Rom's is
 *  1/16): its response at the frequency of `c = cos(w / 2)`, `(1 + 8e)·c − 8e·c³`. */
const fourTap = (e: number, c: number) => (1 + 8 * e) * c - 8 * e * c ** 3
const mostGain = (e: number) =>
  Math.max(...Array.from({ length: 1001 }, (_, k) => fourTap(e, k / 1000)))

test('no four-tap kernel passes more of half Nyquist without passing more than one below it', () => {
  for (let k = 0; k <= 40; k++) {
    const e = k / 200
    const atHalf = fourTap(e, Math.cos(HALF_NYQUIST / 2))
    if (atHalf > AXIS + 1e-9) assert.ok(mostGain(e) > 1 + 1e-6, `e = ${e}: ${atHalf}`)
  }
  // The 0.95 asked takes `e` = 0.086, whose gain reaches 1.0175 near a period of seven texels.
  const asked = (0.95 - Math.SQRT1_2) / (2 * Math.SQRT2)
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
