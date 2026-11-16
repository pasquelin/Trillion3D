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
// A series may draw the line only over a share of each render texel's height, a column of dots one
// render texel apart (`dots`), each texel's sample meeting it where the jitter puts it in both axes,
// the history read where the sample falls; the line may be holes through the wall, farther than it
// (`hole`), which the depth's witness finds no ridge in; and the series may run the flicker measure
// before the measure, at the count rates of a frame `frameMs` long, its history kept image to image
// as its eight bits keep it, a quad settled where its witness or its swings say so
// (`flickerSettledColumns`).
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { bilinearRead } from '../../materials/texture/bilinear.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { flickerCountRate, THIN_GEOMETRY_PERIODS } from './flickerRates.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import { velocityShader } from './nearestVelocityWgsl.ts'
import { TILE } from './rejectionNetwork.fixture.ts'
import {
  flickerSettledColumns,
  flickerSettledProgram,
  settledColumns,
  settledMeasureProgram,
  SIXTEEN,
} from './rejectionBand.fixture.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { reprojectShader, WITNESS_SHIFT } from './reprojectWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { type HistoryFrame, runImages } from './stillView.fixture.ts'
import { RIDGE_MARK } from './velocityWgsl.ts'

/** The history's pixels a render texel a side. */
const RATIO = 2
/** The wall and the line in linear light; their device depths (reversed), the line a metre-scale
 *  gap nearer — or a hole through the wall, as far behind it (`LineRun.hole`); a pixel depth error. */
export const WALL = 0.6
export const WIRE = 0.03
const Z_WALL = 0.01
const Z_WIRE = 0.02
const Z_HOLE = 0.005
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
/** The flicker measure's program, made at the first series that runs it. */
let flickerProgram: string | undefined
/** The flicker history of a wall before any image, as its eight bits keep it: its luma, no
 *  gradient, total or count. */
const WALL_FLICKER = [Math.round(255 * Math.sqrt(measureOf(WALL))) / 255, 127 / 255, 0, 0]
/** The uniform the flicker measure reads for a frame `frameMs` long: the level rejecting by it, the
 *  count's fade-in rates (`flickerCountRate`), nothing restarting. */
const flickerViewOf = (frameMs: number) => ({
  params: [0, 0, 0, 0],
  quality: [1, 0, 0, 0],
  preExposure: [1, 1, flickerCountRate(frameMs), flickerCountRate(frameMs, THIN_GEOMETRY_PERIODS)],
  rates: [0, 1 / 65, 0, 0],
})

/** The jitter's phases of a run at the grid's step `step`: its render grid over a history `RATIO`
 *  times its side (`upscalePhases`), 37. */
export const phasesOf = (step: number) => upscalePhases(step * TILE, RATIO * step * TILE)

type Witnessing = {
  witnessSighted: (mark: number[], seen: number[]) => boolean
  stillWitness: (last: number, ridge: boolean, carried: boolean) => number
  stillWitnessed: (word: number) => boolean
}

/** The marks the nearest velocity writes along the row where the texels `met` show the line: a ridge
 *  at the line's texel (`thinRidge` of its 3×3, alike down), the offset toward it beside it; where
 *  the line is a hole (`hole`), farther than the wall, no ridge, the hole's texel taking the wall
 *  beside it. */
function marksOf(met: readonly boolean[], hole: boolean) {
  const held = (t: number) => Math.min(Math.max(t, 0), met.length - 1)
  const depth = (t: number) => (met[held(t)] ? (hole ? Z_HOLE : Z_WIRE) : Z_WALL)
  return met.map((on, t) => {
    const row = [depth(t - 1), depth(t), depth(t + 1)]
    const ridge = thinRidge([...row, ...row, ...row], Z_ERROR) ? RIDGE_MARK : 0
    const nearer = hole ? on : !on && (met[t + 1] || met[t - 1])
    const toward = !nearer ? 0 : hole || met[t + 1] ? 1 : -1
    return [toward ? 0x80 : 0, 0, 0, (toward + 1 + 4) | ridge]
  })
}

/** The witnesses of the row after an image whose texels `met` show the line — a hole where `hole` —,
 *  from `last`, the jitter's `phases` a sighting's; and whether a word holding a witness is
 *  witnessed. */
function witnessesAfter(
  met: readonly boolean[],
  last: readonly number[],
  phases: number,
  hole: boolean,
) {
  const marks = marksOf(met, hole)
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

/** Where a run of `lineSeries` stands after its last image: the history the update wrote last, each
 *  render texel's still witness, the images run, the index of the next, and the flicker history of
 *  each grid texel where the flicker measure runs. */
export interface LineState {
  readonly history: HistoryFrame
  readonly witnesses: readonly number[]
  readonly images: number
  readonly flicker?: readonly (readonly number[])[]
}

/** A run of `lineSeries`: the analysis grid's step (1 or 2, `analysisStepOf`), over a band of the
 *  rejection's tile, `TILE` grid texels across; the lines' left sides (`lines`) and their width in
 *  render texels; whether a witnessed grid texel is settled (none where false); the images; the
 *  history pixels of row 3 read; the layers' word (`TaaView.layers`: none, a still image, by
 *  default); the light falling on the wall and the lines at each image, a factor of both (1 by
 *  default); and where it starts (`start`, a run's `state`: from a wall's history, none witnessed,
 *  at the image 0 by default); the top and the height, in a render texel's, of the dots the lines are
 *  drawn as (`dots`, the whole height by default); whether they are holes through the wall, farther
 *  than it, which the depth's witness looks at as it does a line (`hole`, a line nearer by default);
 *  the frame's length where the flicker measure runs (`frameMs`, none by default). */
export interface LineRun {
  readonly step: number
  readonly lines: readonly number[]
  readonly width: number
  readonly witness: boolean
  readonly images: number
  readonly pixels: readonly (readonly [number, number])[]
  readonly layers?: readonly number[]
  readonly light?: (image: number) => number
  readonly start?: LineState
  readonly dots?: readonly [number, number]
  readonly hole?: boolean
  readonly frameMs?: number
}

/** The series of `run`: each image after the first, the largest change of a pixel since the image
 *  before and the largest fall of a validity; each image's colours and validities of the pixels
 *  read; and where the run stands after its last image (`state`). */
export function lineSeries(run: LineRun) {
  const render = run.step * TILE
  const phases = phasesOf(run.step)
  const lit = (s: number) => run.lines.some((from) => s >= from && s < from + run.width)
  // Where a sample falls in its texel's height meets the dots (all of it, no dots told).
  const inDots = (y: number) => {
    const f = y - Math.floor(y)
    return !run.dots || (f >= run.dots[0] && f < run.dots[0] + run.dots[1])
  }
  let light = 1
  // Where the band's samples fall in their texels' height, this image's.
  let across = 0.5
  const shade = (s: number, y = across) => (lit(s) && inDots(y) ? WIRE : WALL) * light
  const scene = (x: number, y: number) => [shade(x, y), shade(x, y), shade(x, y), 1]
  let witnesses = [...(run.start?.witnesses ?? Array<number>(render).fill(0))]
  let from = run.start?.history
  let flicker = run.start?.flicker ?? Array.from({ length: TILE }, () => WALL_FLICKER)
  const first = run.start?.images ?? 0
  let colour: number[] | undefined, validity: number[] | undefined
  const steps: number[] = [],
    drops: number[] = [],
    colours: number[][] = [],
    validities: number[][] = []
  const jitter = new Float64Array(2)
  for (let n = first; n < first + run.images; n++) {
    light = run.light?.(n) ?? 1
    taaJitter(n, jitter, phases)
    across = 0.5 + jitter[1]
    const samples = Array.from({ length: render }, (_, t) => t + 0.5 - jitter[0])
    // A witness is a ridge of the depth where a sample meets the line, a hole none.
    const met = samples.map((s) => lit(s) && inDots(across))
    const told = run.witness ? witnessesAfter(met, witnesses, phases, !!run.hole) : undefined
    witnesses = told?.next ?? witnesses
    // The history's row the band's samples fall in: a line's row 3, the dots' where the jitter falls.
    const row = run.dots ? Math.floor((1 + across) * RATIO) : 3
    const past = (s: number) => (from ? from.color.load([Math.floor(s * RATIO), row])[0] : WALL)
    // Each grid texel's texels: their samples, their witnesses.
    const of = <T>(values: readonly T[], g: number) =>
      values.slice(g * run.step, (g + 1) * run.step)
    const grid = Array.from({ length: TILE }, (_, g) => g)
    const composed = grid.map((g) => meanOf(of(samples, g).map((s) => shade(s))))
    const input = composed.map(measureOf)
    const history = grid.map((g) => measureOf(meanOf(of(samples, g).map(past))))
    const settled = grid.map((g) => !!told?.witnessed(maxOf(of(witnesses, g))))
    let columns: readonly { blend: number; lift: number }[]
    if (run.frameMs === undefined) {
      columns = settledColumns(MEASURE, SIXTEEN, input, history, settled)
    } else {
      flickerProgram ??= flickerSettledProgram(true)
      const texels = grid.map((g) => ({
        composed: composed[g],
        input: input[g],
        history: history[g],
        witnessed: settled[g],
        words: flicker[g],
      }))
      const view = flickerViewOf(run.frameMs)
      const found = flickerSettledColumns(flickerProgram, SIXTEEN, view, texels)
      flicker = found.map(({ words }) => words)
      columns = found
    }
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
    validities.push(valid)
    if (colour && validity) {
      steps.push(maxOf(now.map((v, i) => Math.abs(v - colour![i]))))
      drops.push(maxOf(valid.map((v, i) => validity![i] - v)))
    }
    colour = now
    validity = valid
  }
  const state: LineState = { history: from!, witnesses, images: first + run.images, flicker }
  return { steps, drops, colours, validities, state }
}
