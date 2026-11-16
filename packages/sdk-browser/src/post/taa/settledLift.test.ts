// A line under a render texel at a view settled still keeps its history (#1598). Measured on the
// history as it stands, the clamp's lift of a still line is lost on each image whose jitter misses
// it in every texel around, its sample in the history pixel the line darkens: the history is darker
// than every input texel there, as a band the input no longer shows is — the two are one in an
// image. The history update then held the line's history to the wall and dropped its validity, and
// the next image that met the line drew it again: the line blinked at rest. They differ in time: a
// band leaves on an image where something moved, the line comes back within the cycle. Where the
// view has been still as many images in a row as its history takes to forget the view before
// (`viewSettled`, `TaaView.draws.z`), nothing its history holds can have left, every value of it an
// image showed at some phase: a still quad's lift is measured on its history held onto the image
// (`measureRejection`'s `settled`), as the rejection's. Elsewhere, the band's law as it was.
// The shipped texts: the view's word (`frame.fixture.ts`); the entry from the held histories to the
// measure, 32 and 16 bits (the 16-bit arithmetic in double precision), a band of the tile in
// lockstep, a vertical line alike down it, under the engine's own jitter (`taaJitter`, 37 phases at
// half the display's side); the history update image after image (`stillView.fixture.ts`).
// Mutants, each red here: the lift as it stands whatever settled
// (`select(unheld[r],heldHistory[r],settled[r])` → `unheld[r]`); held whatever (→ `heldHistory[r]`:
// `staleLift.test.ts` red too); the load not reading the view's word (`&&view.draws.z!=0u` taken
// out); the pass not telling it (`layerTerms.settled` false), telling it on an image where
// something moves (`s/layerTerms\.settled = layerTerms\.still && viewSettled/layerTerms.settled = viewSettled/`
// in `frame.ts`), or before the view forgot (`frame.accumulated >=` → `frame.accumulated + 1000 >=`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { DISPLAY_STEP_ERROR } from './colorSpaceWgsl.ts'
import { runtime } from './frame.fixture.ts'
import { historySampleLaws } from './historyWgsl.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import { taaForgettingImages } from './landing.ts'
import { LANE_ROWS_GUARANTEED as ROWS } from './rejectionNetworkWgsl.ts'
import { inLockstep, TILE } from './rejectionNetwork.fixture.ts'
import {
  alikeDown,
  BAND_LANES,
  bandReads,
  HOLD_REGION,
  INNER,
  regionOf,
  SIXTEEN,
} from './rejectionBand.fixture.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { type HistoryFrame, runImages } from './stillView.fixture.ts'

test('a still image tells its view settled once still as many images in a row as a history takes to forget the view before; an image where something moves, none, and the count starts again', () => {
  const { rt, temporal, frame } = runtime()
  const selection = rt.run.gpuSelection as unknown as { posesMoving: boolean }
  const settledOf = (uniform: Float32Array | null) =>
    new Uint32Array(uniform!.buffer, uniform!.byteOffset)[TAA_VIEW.at.draws + 2]
  selection.posesMoving = false
  // The view forgets at the reach its still images give it (`taaForgettingImages`): 231 images here.
  const words = Array.from({ length: 300 }, () => settledOf(frame(true)))
  const forgotten = taaForgettingImages(temporal.frame, 64, 64)
  assert.ok(forgotten + 2 < words.length, `${forgotten} images to forget`)
  assert.ok(
    words.slice(0, forgotten - 1).every((w) => w === 0),
    'none before the view forgot',
  )
  assert.ok(
    words.slice(forgotten + 1).every((w) => w === 1),
    'settled once it forgot',
  )
  // A placement moves: that image tells none, nor the still ones after it.
  selection.posesMoving = true
  assert.equal(settledOf(frame(true)), 0, 'an image where something moves')
  selection.posesMoving = false
  assert.equal(settledOf(frame(true)), 0, 'the count started again')
  // The load reads it for a still quad alone.
  const shipped = wgslSource(rejectShadingShader('rgba8unorm'))
  assert.match(shipped, /settled\[r\]=phased\[r\]&&view\.draws\.z!=0u;/)
})

/** The shipped program, with its entry's text from the held histories to the measure a function of
 *  its own (`settledMeasured`), whether each texel is settled given: no flicker error, nothing
 *  relaxed. */
function programOf(half: boolean) {
  const program = wgslSource(rejectShadingShader('rgb10a2unorm', half))
  const F = half ? 'f16' : 'f32'
  const of = (T: string) => `array<${T},${ROWS}>`
  return `${program}
fn settledMeasured(exposedInput:PxW3,exposedHistory:PxW3,settled:${of('bool')})->Measured{
 var cellError:${of(F)};var relax:${of(F)};let relaxing=false;
${regionOf(program, HOLD_REGION)}
 return measured;
}`
}
const PROGRAMS = [
  { name: '32 bits', program: programOf(false), scope: {} },
  { name: '16 bits', program: programOf(true), scope: SIXTEEN },
]

/** The wall lit and the line dark in the measurement space, a grey each; the contrast. */
const LIT = 0.36
const LINE = 0.04
const C = LIT - LINE
const Q = DISPLAY_STEP_ERROR
/** The line's left side in render texels, in texel 14; the history's pixels a render texel a side;
 *  the jitter's phases at that size; the line's widths in render texels. */
const FROM = 14.3
const COLUMN = 14
const RATIO = 2
const PHASES = upscalePhases(TILE, RATIO * TILE)
const WIDTHS = [0.1, 0.25, 0.5, 1]

/** The jitter's offset across, in render texels, of image `n` (`taaJitter`). */
function jitterOf(n: number) {
  const jitter = new Float64Array(2)
  taaJitter(n, jitter, PHASES)
  return jitter[0]
}
/** The share of history pixel `k` a line `width` wide covers. */
const coverOf = (width: number, k: number) =>
  Math.max(0, Math.min((k + 1) / RATIO, FROM + width) - Math.max(k / RATIO, FROM)) * RATIO

/** What the texels of the band hand the measure under the jitter `jx`: each samples the scene at
 *  its centre less the jitter (`sceneColorAt`), and its history where that sample falls
 *  (`phaseColorAt`), the history converged on the line's cover of each pixel; whether some texel's
 *  sample meets the line, and how much darker the line's texel's history is than the wall. */
function patternOf(width: number, jx: number) {
  const samples = Array.from({ length: TILE }, (_, t) => t + 0.5 - jx)
  const input = samples.map((s) => (s >= FROM && s < FROM + width ? LINE : LIT))
  const history = samples.map((s) => LIT - C * coverOf(width, Math.floor(s * RATIO)))
  return { input, history, met: input.includes(LINE), dark: LIT - history[COLUMN] }
}
type Pattern = ReturnType<typeof patternOf>
/** The patterns a cycle of the jitter gives a line `width` wide, each once. */
function patternsOf(width: number) {
  const seen = new Map<string, Pattern>()
  for (let n = 0; n < PHASES; n++) {
    const pattern = patternOf(width, jitterOf(n))
    seen.set(JSON.stringify([pattern.input, pattern.history]), pattern)
  }
  return [...seen.values()]
}

type Run = {
  settledMeasured: (
    input: number[][],
    history: number[][],
    settled: boolean[],
  ) => { blend: number[]; clampBlend: number[] }
}
type Column = { blend: number; lift: number }
/** The rejection's blend and the clamp's lift at each column of the band, alike down it. */
function columnsOf(program: string, scope: object, pattern: Pattern, settled: boolean) {
  const view = { params: [0, 0, 0, 0], quality: [0, 0, 0, 0] }
  const each = <T>(v: T) => Array<T>(ROWS).fill(v)
  const measure = (run: Run, x: number): Column => {
    const input = each([pattern.input[x], pattern.input[x], pattern.input[x]])
    const history = each([pattern.history[x], pattern.history[x], pattern.history[x]])
    const found = run.settledMeasured(input, history, each(settled))
    alikeDown(x, [found.blend, found.clampBlend])
    return { blend: found.blend[0], lift: found.clampBlend[0] }
  }
  const reads = bandReads(scope, view)
  return inLockstep<Run, Column>(program, ['settledMeasured'], reads, measure, BAND_LANES)
}

const near = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual}, derived ${expected}`)

test('at a view settled still, a line under a render texel keeps its lift and its history at every phase of the jitter; a texel wide, met at every phase, the two laws are one', () => {
  for (const { name, program, scope } of PROGRAMS)
    for (const width of WIDTHS)
      for (const pattern of patternsOf(width)) {
        const found = columnsOf(program, scope, pattern, true)
        // Held to each other, the history and the input of one dark column differ nowhere.
        if (width < 1) {
          for (const x of INNER) {
            assert.equal(found[x].lift, 1, `${name}, ${width} wide, column ${x}: lift`)
            assert.equal(found[x].blend, 1, `${name}, ${width} wide, column ${x}: the rejection`)
          }
          continue
        }
        // Its history within the input's box at every column, held or not it is the same.
        const asItStands = columnsOf(program, scope, pattern, false)
        assert.deepEqual(found, asItStands, `${name}, ${width} wide`)
      }
})

/**
 * The lift where the view has not settled, derived: on an image whose jitter misses the line in
 * every texel, the input is the wall, the history −h at the line's column (its sample's pixel's
 * cover times the contrast), none else; blurred, −h/2 there and −h/4 beside. The box is the wall's,
 * the clamp error twice the display's step `Q`: the shares kept `4Q/h` and `8Q/h`, the medians
 * `8Q/h` over the three columns, the least of three of them over five. Elsewhere whole.
 */
const liftUnsettled = (pattern: Pattern, x: number) =>
  !pattern.met && pattern.dark > 0 && Math.abs(x - COLUMN) <= 2 ? (8 * Q) / pattern.dark : 1

test('where the view has not settled, the line loses its lift on each image whose jitter misses it in every texel, its sample in the pixel the line darkens: the band’s law as it was', () => {
  for (const { name, program, scope } of PROGRAMS)
    for (const width of WIDTHS.filter((w) => w < 1)) {
      let lost = 0
      for (const pattern of patternsOf(width)) {
        const found = columnsOf(program, scope, pattern, false)
        for (const x of INNER) {
          near(found[x].lift, liftUnsettled(pattern, x), `${name}, ${width} wide, column ${x}`)
          assert.equal(found[x].blend, 1, `${name}, ${width} wide, column ${x}: the rejection`)
        }
        if (found[COLUMN].lift < 0.25) lost++
      }
      assert.ok(lost > 0, `${name}, ${width} wide: an image of the cycle loses it`)
    }
})

/** The wall and the line in linear light, a grey each. */
const WALL = 0.6
const WIRE = 0.03
const measureOf = (x: number) => (x / (x + 0.17)) ** 2
/** The history pixels of row 3 over texels 12 to 17. */
const PIXELS = Array.from({ length: 12 }, (_, i) => [24 + i, 3] as const)
const SHIPPED = taaResolveShader()

/** The largest change of a pixel from one image to the next over the cycles after the first, the
 *  line `width` wide, under the words the measure gives each image at a view `settled` or not: the
 *  lift whole (above), or, where an image's jitter misses the line, the one derived from the line's
 *  texel's history where it samples. */
function largestStep(width: number, settled: boolean) {
  const scene = (x: number) => {
    const v = x >= FROM && x < FROM + width ? WIRE : WALL
    return [v, v, v, 1]
  }
  let from: HistoryFrame | undefined
  let before: number[] | undefined
  let largest = 0
  for (let n = 0; n < 3 * PHASES; n++) {
    let lift = 1
    const sample = COLUMN + 0.5 - jitterOf(n)
    if (!settled && from && !(sample >= FROM && sample < FROM + width)) {
      const past = from.color.load([Math.floor(sample * RATIO), 3])[0]
      const dark = measureOf(WALL) - measureOf(past)
      if (dark > 8 * Q) lift = (8 * Q) / dark
    }
    const { colours, last } = runImages(
      {
        history: [RATIO * TILE, 8],
        render: [TILE, 4],
        scene,
        words: [1, lift, 1 - lift, 0],
        colour: [WALL, WALL, WALL, 1],
        validity: 1,
        from,
        first: n,
        images: 1,
        pixels: PIXELS,
      },
      SHIPPED,
    )
    from = last
    const now = colours[0].map((c) => c[0])
    if (n > PHASES) largest = Math.max(largest, maxOf(now.map((v, i) => Math.abs(v - before![i]))))
    before = now
  }
  return largest
}

test('the history update then holds the line: after the first cycle an image moves its pixels by its share of a whole history at most, where the lift lost made them blink past it', () => {
  // A whole history kept takes an image of full alignment at its share (`hysteresis`), the line's
  // tone weight over the wall's at most more, as far as the contrast; the store's rounding beside.
  const { hysteresis } = historySampleLaws(1)
  const tone = (4 * WALL + 4) / (4 * WIRE + 4)
  const share = (hysteresis * tone) / (1 - hysteresis + hysteresis * tone)
  const most = share * (WALL - WIRE) + 2 ** -10
  for (const width of WIDTHS.filter((w) => w < 1)) {
    const settled = largestStep(width, true)
    const unsettled = largestStep(width, false)
    assert.ok(settled <= most, `${width} wide, settled: ${settled}, at most ${most}`)
    assert.ok(unsettled > most, `${width} wide, not settled: ${unsettled}, past ${most}`)
  }
})
