// A still line under a render texel run image after image through the shipped texts (#1598): dark
// upright lines on a lit wall, the camera standing, the view never settled (`TaaView.draws.z` 0, as on
// every image where something moves elsewhere), a history twice the render's side. Each image: the
// nearest velocity's ridge at the texel whose sample meets a line (`thinRidge`), the texels beside
// it taking its surface (the marks' offset, as `nearestSurface` takes a nearer one); each texel's
// still witness from its last (`witnessSighted`, `stillWitness`); the shading rejection's measure of
// the band over its grid — the render texels at the step 1, their 2 × 2 pooled at the step 2, the
// image's colour and the history's at the texels' samples as means of their light (`quadColor`,
// `phaseColorAt`), the witness as the most of theirs (`quadWord`) —, a grid texel settled where its
// word is witnessed (`stillWitnessed`, every grid texel still: `standsStill`), its history where its
// texels' samples fall in the history the update wrote the image before; the words each render texel
// reads (`analysisAt`: its own grid texel's at the step 1, the grid read bilinearly at its centre at
// the step 2); the history update (`runImages`) with those words and the layers' word given.
// The measure is the 16-bit program's text run in double precision (`SIXTEEN`): the same operations
// as the 32-bit text's, each pair of values through one exchange (`share2`) where the 32-bit text
// takes two, so the band's lockstep, which runs the tile again at each meeting of its lanes, runs it
// some forty per cent fewer times an image — what a series spends most of its time on.
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { bilinearRead } from '../../materials/texture/bilinear.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import { velocityShader } from './nearestVelocityWgsl.ts'
import { TILE } from './rejectionNetwork.fixture.ts'
import { settledColumns, settledMeasureProgram, SIXTEEN } from './rejectionBand.fixture.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { reprojectShader, WITNESS_SHIFT } from './reprojectWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { type HistoryFrame, runImages, wholeHistoryStep } from './stillView.fixture.ts'
import { RIDGE_MARK } from './velocityWgsl.ts'

/** The history's pixels a render texel a side. */
const RATIO = 2
/** The wall and the line in linear light; their device depths (reversed), the line a metre-scale
 *  gap nearer; a pixel depth error. */
export const WALL = 0.6
export const WIRE = 0.03
const Z_WALL = 0.01
const Z_WIRE = 0.02
const Z_ERROR = 1e-5
/** The rows of the analysis grid the words are read over, alike down. */
const GRID_ROWS = 4

const SHIPPED = taaResolveShader()
const MEASURE = settledMeasureProgram(true)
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
const meanOf = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length

/** The jitter's phases of a run at the grid's step `step`: its render grid over a history `RATIO`
 *  times its side (`upscalePhases`), 37. */
export const phasesOf = (step: number) => upscalePhases(step * TILE, RATIO * step * TILE)

type Witnessing = {
  witnessSighted: (mark: number[], seen: number[]) => boolean
  stillWitness: (last: number, ridge: boolean, carried: boolean) => number
  stillWitnessed: (word: number) => boolean
}

/** The marks the nearest velocity writes along the row where the texels `met` show the line: a ridge
 *  at the line's texel (`thinRidge` of its 3×3, alike down), the offset toward it beside it. */
function marksOf(met: readonly boolean[]) {
  const held = (t: number) => Math.min(Math.max(t, 0), met.length - 1)
  const depth = (t: number) => (met[held(t)] ? Z_WIRE : Z_WALL)
  return met.map((on, t) => {
    const row = [depth(t - 1), depth(t), depth(t + 1)]
    const ridge = thinRidge([...row, ...row, ...row], Z_ERROR) ? RIDGE_MARK : 0
    const toward = on ? 0 : met[t + 1] ? 1 : met[t - 1] ? -1 : 0
    return [toward ? 0x80 : 0, 0, 0, (toward + 1 + 4) | ridge]
  })
}

/** The witnesses of the row after an image whose texels `met` show the line, from `last`, the
 *  jitter's `phases` a sighting's; and whether a word holding a witness is witnessed. */
function witnessesAfter(met: readonly boolean[], last: readonly number[], phases: number) {
  const marks = marksOf(met)
  const held = (t: number) => Math.min(Math.max(t, 0), met.length - 1)
  const run = shaderRun<Witnessing>(
    REPROJECT,
    ['witnessSighted', 'stillWitness', 'stillWitnessed'],
    {
      view: { draws: [0, 0, 0, phases], render: [met.length, 4, 1 / met.length, 1 / 4] },
      marks: { load: ([x]: number[]) => marks[held(x)] },
      textureLoad: (t: { load(c: number[]): number[] }, c: number[]) => t.load(c),
    },
  )
  const next = last.map((w, t) => run.stillWitness(w, run.witnessSighted(marks[t], [t, 3]), true))
  return { next, witnessed: (w: number) => run.stillWitnessed(w * 2 ** WITNESS_SHIFT) }
}

/** The update's `analysisAt` over a grid of the step `step` whose texel `g` holds the words
 *  `words[g]`, alike down: a load, a bilinear tap clamped to the edge, a gather of the bits. */
function analysisReadOf(step: number, words: readonly number[][]) {
  const across = words.length
  const texel = (i: number) => words[Math.min(Math.max(i, 0), across - 1)]
  const { analysisAt } = shaderRun<{ analysisAt: (c: number[]) => number[] }>(
    SHIPPED,
    ['analysisAt'],
    {
      view: {
        shadingStep: [step, 1 / step, across, GRID_ROWS],
        shadingGrid: [across, GRID_ROWS, 1 / across, 1 / GRID_ROWS],
      },
      rejection: {},
      historySampler: {},
      textureLoad: (_: unknown, c: number[]) => [...texel(c[0])],
      textureDimensions: () => [across, GRID_ROWS],
      textureSampleLevel: (_: unknown, __: unknown, uv: number[]) =>
        [0, 1, 2, 3].map((k) =>
          bilinearRead((i) => texel(i)[k], across, GRID_ROWS, uv[0] * across, uv[1] * GRID_ROWS),
        ),
    },
  )
  return analysisAt
}

/** A run of `lineSeries`: the analysis grid's step (1 or 2, `analysisStepOf`), over a band of the
 *  rejection's tile, `TILE` grid texels across; the lines' left sides (`lines`) and their width in
 *  render texels; whether a witnessed grid texel is settled (none where false); the images; the
 *  history pixels of row 3 read; and the layers' word (`TaaView.layers`: none, a still image, by
 *  default). The run starts from a wall's history, none witnessed, at the image 0. */
export interface LineRun {
  readonly step: number
  readonly lines: readonly number[]
  readonly width: number
  readonly witness: boolean
  readonly images: number
  readonly pixels: readonly (readonly [number, number])[]
  readonly layers?: readonly number[]
}

/** The series of `run`: each image after the first, the largest change of a pixel since the image
 *  before and the largest fall of a validity; and each image's colours of the pixels read. */
export function lineSeries(run: LineRun) {
  const render = run.step * TILE
  const phases = phasesOf(run.step)
  const lit = (s: number) => run.lines.some((from) => s >= from && s < from + run.width)
  const shade = (s: number) => (lit(s) ? WIRE : WALL)
  const scene = (x: number) => [shade(x), shade(x), shade(x), 1]
  let witnesses = Array<number>(render).fill(0)
  let from: HistoryFrame | undefined
  let colour: number[] | undefined, validity: number[] | undefined
  const steps: number[] = [],
    drops: number[] = [],
    colours: number[][] = []
  const jitter = new Float64Array(2)
  for (let n = 0; n < run.images; n++) {
    taaJitter(n, jitter, phases)
    const samples = Array.from({ length: render }, (_, t) => t + 0.5 - jitter[0])
    const told = witnessesAfter(samples.map(lit), witnesses, phases)
    witnesses = told.next
    const past = (s: number) => (from ? from.color.load([Math.floor(s * RATIO), 3])[0] : WALL)
    // Each grid texel's texels: their samples, their witnesses.
    const of = <T>(values: readonly T[], g: number) =>
      values.slice(g * run.step, (g + 1) * run.step)
    const grid = Array.from({ length: TILE }, (_, g) => g)
    const input = grid.map((g) => measureOf(meanOf(of(samples, g).map(shade))))
    const history = grid.map((g) => measureOf(meanOf(of(samples, g).map(past))))
    const settled = grid.map((g) => run.witness && told.witnessed(maxOf(of(witnesses, g))))
    const columns = settledColumns(MEASURE, SIXTEEN, input, history, settled)
    const analysisAt = analysisReadOf(
      run.step,
      columns.map(({ blend, lift }) => [blend, lift, 1 - lift, 0]),
    )
    const ran = runImages(
      {
        history: [RATIO * render, 8],
        render: [render, 4],
        scene,
        words: (c) => analysisAt([c[0], c[1]]),
        colour: [WALL, WALL, WALL, 1],
        validity: 1,
        from,
        first: n,
        images: 1,
        pixels: run.pixels,
        layers: run.layers,
      },
      SHIPPED,
    )
    from = ran.last
    const now = ran.colours[0].map((c) => c[0])
    const valid = ran.validities[0]
    colours.push(now)
    if (colour && validity) {
      steps.push(maxOf(now.map((v, i) => Math.abs(v - colour![i]))))
      drops.push(maxOf(valid.map((v, i) => validity![i] - v)))
    }
    colour = now
    validity = valid
  }
  return { steps, drops, colours }
}

/** That a witnessed series held its line: no validity ever fell, and from image `settled` on no
 *  pixel moved by more than its share of a whole history an image. */
export function heldWitnessed({ steps, drops }: ReturnType<typeof lineSeries>, settled: number) {
  const fallen = drops.findIndex((d) => d > 0)
  assert.equal(fallen, -1, `a validity fell by ${drops[fallen]} at the image ${fallen + 1}`)
  const largest = maxOf(steps.slice(settled))
  const most = wholeHistoryStep(WALL, WIRE)
  assert.ok(largest <= most, `an image moved a pixel by ${largest}, at most ${most}`)
}
