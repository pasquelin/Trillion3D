// A still line under a render texel is never erased while anything moves elsewhere (#1598). Two
// cycles of the jitter (74 images at half the display's side, 37 phases) of a dark upright line half
// a render texel wide on a lit wall — met by 19 of the 37 phases, at texel 14 alone —, the camera
// standing, the view never settled (`TaaView.draws.z` 0, as on every image where something moves
// elsewhere). Each image, from the shipped texts: the nearest velocity's ridge at the texel whose
// sample meets the line (`thinRidge`), the texels beside it taking its surface (the marks' offset, as
// `nearestSurface` takes a nearer one); each texel's still witness from its last (`witnessSighted`,
// `stillWitness`); the shading rejection's measure of the band, a column settled where its word is
// witnessed (`stillWitnessed`, every quad still: `standsStill`), its history where its sample falls
// (`phaseColorAt`) in the history the update wrote the image before; the history update
// (`runImages`) with each column's words. No validity ever falls, the first cycle's images
// included, and past the first cycle no pixel moves by more than its share of a whole history an
// image. The history update carries texel 14's sample into the history pixels up to a texel and a
// half from it, where texels 13 and 15 sample at some phases: within the first cycle, on an image
// whose jitter misses the line, the history's 3 × 3 at texels 13 to 15 was darker than the input
// everywhere and the witnessed texels lost their rejection and lift, the history held to the wall
// (red before the 5 × 5 history box of a settled texel, `holdText`: a validity fall of 0.85 at the
// image 31, more each cycle). The same series with no witness — its twin, what each mutant of the
// witness below makes of it — erases the line.
// Mutants, each red here: in `rejectionWgsl.ts`
// `s/settled\[r\]=phased\[r\]&&\(view\.draws\.z!=0u\|\|stillWitnessed\(word\[r\]\)\);/settled[r]=phased[r]\&\&view.draws.z!=0u;/`
// (`settledLift.test.ts` too),
// `s/if\(settled\[r\]\)\{historyBox\.lo\[r\]=wide\.first\.lo\[r\];historyBox\.hi\[r\]=wide\.second\.hi\[r\];\}//`
// (the 3 × 3 history box at a settled texel); in `reprojectWgsl.ts`
// `s/return max\(last,1u\)-1u;/return 0u;/` (none past its sighting),
// `s/fn stillWitnessed\(word:u32\)->bool\{return \(word>>\$\{WITNESS_SHIFT\}u\)!=0u;\}/fn stillWitnessed(word:u32)->bool{return false;}/`.
// A witness shorter than the line's gaps (`s/if\(ridge\)\{return min\(view\.draws\.w,255u\);\}/if(ridge){return 4u;}/`)
// is red in `reprojectKernel.test.ts`, which reads the phases the kernel writes at a sighting.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import { velocityShader } from './nearestVelocityWgsl.ts'
import { TILE } from './rejectionNetwork.fixture.ts'
import { settledColumns, settledMeasureProgram } from './rejectionBand.fixture.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { reprojectShader, WITNESS_SHIFT } from './reprojectWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { type HistoryFrame, runImages, wholeHistoryStep } from './stillView.fixture.ts'
import { RIDGE_MARK } from './velocityWgsl.ts'

/** The history's pixels a render texel a side; the jitter's phases. */
const RATIO = 2
const PHASES = upscalePhases(TILE, RATIO * TILE)
/** The line's left side in render texels (texel 14); the wall and the line in linear light; their
 *  device depths (reversed), the line a metre-scale gap nearer; a pixel depth error. */
const FROM = 14.3
const WALL = 0.6
const WIRE = 0.03
const Z_WALL = 0.01
const Z_WIRE = 0.02
const Z_ERROR = 1e-5
/** The history pixels of row 3 over texels 12 to 17. */
const PIXELS = Array.from({ length: 12 }, (_, i) => [24 + i, 3] as const)

const SHIPPED = taaResolveShader()
const MEASURE = settledMeasureProgram(false)
const REPROJECT = reprojectShader('rgba16float')
const { thinRidge } = shaderRun<{ thinRidge: (z: number[], zError: number) => boolean }>(
  velocityShader(),
  ['thinRidge'],
  {},
)
const { linearToMeasure } = shaderRun<{ linearToMeasure: (c: number[]) => number[] }>(
  rejectShadingShader('rgb10a2unorm'),
  ['linearToMeasure'],
  {},
)
const measureOf = (v: number) => linearToMeasure([v, v, v])[0]

type Witnessing = {
  witnessSighted: (mark: number[], seen: number[]) => boolean
  stillWitness: (last: number, ridge: boolean, carried: boolean) => number
  stillWitnessed: (word: number) => boolean
}
const held = (t: number) => Math.min(Math.max(t, 0), TILE - 1)

/** The marks the nearest velocity writes along the row where the texels `met` show the line: a ridge
 *  at the line's texel (`thinRidge` of its 3×3, alike down), the offset toward it beside it. */
function marksOf(met: readonly boolean[]) {
  const depth = (t: number) => (met[held(t)] ? Z_WIRE : Z_WALL)
  return met.map((on, t) => {
    const row = [depth(t - 1), depth(t), depth(t + 1)]
    const ridge = thinRidge([...row, ...row, ...row], Z_ERROR) ? RIDGE_MARK : 0
    const toward = on ? 0 : met[t + 1] ? 1 : met[t - 1] ? -1 : 0
    return [toward ? 0x80 : 0, 0, 0, (toward + 1 + 4) | ridge]
  })
}

/** The witnesses of the row after an image whose texels `met` show the line, from `last`. */
function witnessed(met: readonly boolean[], last: number[]) {
  const marks = marksOf(met)
  const run = shaderRun<Witnessing>(
    REPROJECT,
    ['witnessSighted', 'stillWitness', 'stillWitnessed'],
    {
      view: { draws: [0, 0, 0, PHASES], render: [TILE, 4, 1 / TILE, 1 / 4] },
      marks: { load: ([x]: number[]) => marks[held(x)] },
      textureLoad: (t: { load(c: number[]): number[] }, c: number[]) => t.load(c),
    },
  )
  const next = last.map((w, t) => run.stillWitness(w, run.witnessSighted(marks[t], [t, 3]), true))
  return { next, settled: next.map((w) => run.stillWitnessed(w * 2 ** WITNESS_SHIFT)) }
}

/** The series of `images` of a line `width` wide, its columns settled where witnessed (`witness`) or
 *  nowhere: each image after the first, the largest change of a pixel since the image before and the
 *  largest fall of a validity. */
function series(width: number, witness: boolean, images: number) {
  const shade = (s: number) => (s >= FROM && s < FROM + width ? WIRE : WALL)
  const scene = (x: number) => [shade(x), shade(x), shade(x), 1]
  let witnesses = Array<number>(TILE).fill(0)
  let from: HistoryFrame | undefined
  let colour: number[] | undefined, validity: number[] | undefined
  const steps: number[] = [],
    drops: number[] = []
  const jitter = new Float64Array(2)
  for (let n = 0; n < images; n++) {
    taaJitter(n, jitter, PHASES)
    const samples = Array.from({ length: TILE }, (_, t) => t + 0.5 - jitter[0])
    const told = witnessed(
      samples.map((s) => shade(s) === WIRE),
      witnesses,
    )
    witnesses = told.next
    const input = samples.map((s) => measureOf(shade(s)))
    const past = (s: number) => (from ? from.color.load([Math.floor(s * RATIO), 3])[0] : WALL)
    const history = samples.map((s) => measureOf(past(s)))
    const settled = told.settled.map((on) => witness && on)
    const columns = settledColumns(MEASURE, {}, input, history, settled)
    const words = (c: readonly number[]) => {
      const { blend, lift } = columns[held(c[0])]
      return [blend, lift, 1 - lift, 0]
    }
    const run = runImages(
      {
        history: [RATIO * TILE, 8],
        render: [TILE, 4],
        scene,
        words,
        colour: [WALL, WALL, WALL, 1],
        validity: 1,
        from,
        first: n,
        images: 1,
        pixels: PIXELS,
      },
      SHIPPED,
    )
    from = run.last
    const now = run.colours[0].map((c) => c[0])
    const valid = run.validities[0]
    if (colour && validity) {
      steps.push(maxOf(now.map((v, i) => Math.abs(v - colour![i]))))
      drops.push(maxOf(valid.map((v, i) => validity![i] - v)))
    }
    colour = now
    validity = valid
  }
  return { steps, drops }
}

test('a still line under a render texel, witnessed, is never erased over two cycles of the jitter: no validity ever falls, and past the first cycle no pixel moves by more than its share of a whole history an image', () => {
  const most = wholeHistoryStep(WALL, WIRE)
  const { steps, drops } = series(0.5, true, 2 * PHASES)
  const fallen = drops.findIndex((d) => d > 0)
  assert.equal(fallen, -1, `a validity fell by ${drops[fallen]} at the image ${fallen + 1}`)
  const largest = maxOf(steps.slice(PHASES))
  assert.ok(largest <= most, `an image moved a pixel by ${largest}, at most ${most}`)
})

// The witnessed series' twin, the same line over the same images, no column settled: what every
// mutant of the witness above makes of it. The band's law cuts the line on the images whose jitter
// misses it, its history held to the wall and its validity dropped. Over a cycle and four images
// (41) a quarter of a texel's line was not yet dark enough in the history for its cut to step past a
// share: the line half a texel wide is, within the first cycle.
test('the same line with no witness is erased: the band’s law alone', () => {
  const { steps, drops } = series(0.5, false, 2 * PHASES)
  assert.ok(maxOf(drops) > 0.5, `a validity fell by ${maxOf(drops)}`)
  assert.ok(
    maxOf(steps.slice(PHASES)) > wholeHistoryStep(WALL, WIRE),
    `a pixel moved past its share: ${maxOf(steps.slice(PHASES))}`,
  )
})
