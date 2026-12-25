// A bed seen through water that stands, bent evenly, the history four times the image's side (#1774). Each pixel of the water reads the
// copy's nearest texel and tells where that was: the places the history's pixels are given in a cycle of the jitter differ from one pixel
// to the next, a few each. Weighed under the whole slope of the kernel they left the edges of the stones uneven, a pixel dark and the next
// pale; under the slope `TOLD_SLOPE` holds them to, the edges are even. The update runs as shipped (`runImages`).
// Mutant, red here: the slope never held (`min(ratioP,…)` → `ratioP`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { SAMPLE_PLACE_WGSL } from './samplePlaceWgsl.ts'
import { type HistoryFrame, runImages } from './stillView.fixture.ts'

const RATIO = 4
/** The render texels across, those left out at each side, and the images: a cycle of the jitter. */
const WIDTH = 16
const MARGIN = 3
/** The history's rows read, from the first, two render texels' in. */
const [FIRST, ROWS] = [8, 8]
const PHASES = upscalePhases(WIDTH, 2 * WIDTH)
const IMAGES = PHASES
/** The texels of the copy a texel of the water spans, and the stones' stride and width on it. */
const BENT = 0.913
const [STRIDE, STONE] = [5.3, 2.6]
const [DARK, PALE] = [0.045, 0.3]
const levelOf = (v: number) => 255 * Math.max(v, 0) ** (1 / 2.2)
const bed = (x: number) => (((x % STRIDE) + STRIDE) % STRIDE < STONE ? DARK : PALE)

const { withPlace } = shaderRun<{ withPlace: (N: number[], place: number[]) => number[] }>(
  wgslProgram('', [SAMPLE_PLACE_WGSL]),
  ['withPlace'],
  {},
)
const PLACED = taaResolveShader(false, undefined, { placed: true })
const SLOPE = /min\(ratioP,[^)]*\)\),bent/

/** How far the levels of the history's pixels lie from the mean of their column, the root of the mean square. */
function unevenOf(program: string) {
  const pixels = Array.from(
    { length: ROWS * RATIO * WIDTH },
    (_, i) => [i % (RATIO * WIDTH), FIRST + Math.floor(i / (RATIO * WIDTH))] as const,
  )
  const jitter = new Float64Array(2)
  let from: HistoryFrame | undefined
  let shown: number[] = []
  for (let n = 0; n < IMAGES; n++) {
    taaJitter(n, jitter, PHASES)
    // The copy's texel nearest to where the bent ray of the water at `x` ends, and how far right of `x` the water shows it.
    const read = (x: number, j: number) => Math.round(BENT * x - 0.5 + j) + 0.5 - j
    const placeAt = (t: number, j: number) => read(t + 0.5 - j, j) / BENT - (t + 0.5 - j)
    const { colours, last } = runImages(
      {
        history: [RATIO * WIDTH, 6 * RATIO],
        render: [WIDTH, 6],
        scene: (x) => {
          const v = bed(read(x, jitter[0]!))
          return [v, v, v, 1]
        },
        stubs: {
          place: {
            load: (t: number[]) => [
              ...withPlace(
                [0, 1, 0],
                [0, 1].map((axis) => placeAt(t[axis]!, (axis ? -1 : 1) * jitter[axis]!)),
              ),
              0,
            ],
          },
        },
        words: [1, 1, 0, 0],
        colour: [PALE, PALE, PALE, 1],
        validity: 0,
        fresh: !n,
        from,
        first: n,
        images: 1,
        pixels,
      },
      program,
    )
    from = last
    shown = colours[0]!.map((c) => c[0]!)
  }
  // The bed is the same down the image: what differs from one row to the next is the kernel's.
  let [sum, count] = [0, 0]
  for (let x = MARGIN * RATIO; x < (WIDTH - MARGIN) * RATIO; x++) {
    const column = Array.from({ length: ROWS }, (_, y) => levelOf(shown[y * RATIO * WIDTH + x]!))
    const mean = column.reduce((m, v) => m + v, 0) / ROWS
    for (const v of column) sum += (v - mean) ** 2
    count += ROWS
  }
  return Math.sqrt(sum / count)
}

test('the edges of a bed the water bends are even where the history is four times the image', () => {
  assert.match(PLACED, SLOPE)
  const [held, whole] = [unevenOf(PLACED), unevenOf(PLACED.replace(SLOPE, 'ratioP,bent'))]
  assert.ok(held < 0.6 * whole, `${held} levels, ${whole} under the whole slope`)
})
