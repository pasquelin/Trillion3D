// A stone that leaves a pixel leaves no trail on the bed (#1774). Under water the depth is the
// surface's: no word marks the stone's edge, and the lift, measured over the stone still beside,
// stays whole there, so the history the bed's pixels hold — the stone's colour — is kept past its box
// and fades at the history's rate. Where the motion around a texel is an object's own
// (`movesApart`), the history is held to the box: the bed is back the image its samples miss the
// stone.
// The shipped texts, image after image: the entry's from the motion's exchange to the words, on a
// band of the tile in lockstep, then the history update under those words. Mutant, red here: the
// motion's edges none (`||movesApart(…)` taken out), the text before the cure.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { halfRound } from '../../../../math/src/float/half.ts'
import { DISPLAY_STEP_ERROR } from './colorSpaceWgsl.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import { bandReads, BAND_LANES, HOLD_REGION, regionOf } from './rejectionBand.fixture.ts'
import { inLockstep, TILE } from './rejectionNetwork.fixture.ts'
import { LANE_ROWS_GUARANTEED as ROWS } from './rejectionNetworkWgsl.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { type HistoryFrame, reprojectionWord, runImages } from './stillView.fixture.ts'

/** The shader that seeks the edges of what moves. */
const SEEKS = [false, undefined, false, ROWS, true] as const
const MOTION = / let around=minMax3x3W2\(moves\)[\s\S]*?\n \}/
const WORDS = /var kept:PxW2;[\s\S]*?raises\[r\]=select\([^\n]*\n \}/
const RULE = /\|\|movesApart\([^;]*\);/g

/** The shipped program and its entry's text from the motions to the lift a function of its own. */
function programOf() {
  const program = wgslSource(rejectShadingShader('rgb10a2unorm', ...SEEKS))
  const of = (T: string) => `array<${T},${ROWS}>`
  return `${program}
fn liftsOf(exposedInput:PxW3,exposedHistory:PxW3,moves:PxW2)->${of('f32')}{
 var cellError:${of('f32')};var relax:${of('f32')};let relaxing=false;var settled:${of('bool')};
 var resurrect:${of('bool')};var other:${of('vec4f')};var guide:${of('vec4f')};var astray:${of('f32')};
 var word:${of('u32')};var nearMoves:${of('bool')};
 for(var r=0;r<${ROWS};r++){guide[r]=vec4f(1.0);word[r]=${reprojectionWord(1)}u;}
${regionOf(program, MOTION)}
${regionOf(program, HOLD_REGION)}
 var clampBlend=measured.clampBlend;
${regionOf(program, WORDS)}
 return lifts;
}`
}

const SHIPPED = programOf()
const BEFORE = SHIPPED.replace(RULE, ';')

/** The bed and the stone in linear light, a grey each, and in the measurement space. */
const BED = 0.6
const STONE = 0.03
const measureOf = (x: number) => (x / (x + 0.17)) ** 2
/** The history's pixels a render texel a side, the render texels a quad of the rejection's grid a side,
 *  the render grid's texels across, the jitter's phases, the stone's left side at the first image and
 *  the render pixels an image it moves right. */
const RATIO = 2
const STEP = 2
const WIDTH = STEP * TILE
const PHASES = upscalePhases(WIDTH, RATIO * WIDTH)
const FROM = 12
const SPEED = 0.3
const IMAGES = 24
/** The image the stone stands from, where it stops. */
const STOPS = 16
/** The history pixels of row 3 over the texels the stone leaves. */
const FIRST_PIXEL = 24
const PIXELS = Array.from({ length: 12 }, (_, i) => [FIRST_PIXEL + i, 3] as const)

type Run = { liftsOf: (input: number[][], history: number[][], moves: number[][]) => number[] }

/** The most a pixel of the bed still differs from it, in the measurement space, `after` images past
 *  the first one whose stone stands two render pixels off it. Where the stone
 *  stops, at the image `stops`, the images after are looked at from three quarters of a render pixel off it. */
function trailOf(program: string, after: number, stops = IMAGES) {
  const view = { params: [0, 0, 0, 0], quality: [0, 0, 0, 0], layers: [0, 0, 1, 0] }
  let from: HistoryFrame | undefined
  let most = 0
  for (let n = 0; n < IMAGES; n++) {
    const jitter = new Float64Array(2)
    taaJitter(n, jitter, PHASES)
    const side = FROM + SPEED * Math.min(n, stops)
    const speed = n > stops ? 0 : SPEED
    const scene = (x: number) => {
      const v = x >= side ? STONE : BED
      return [v, v, v, 1]
    }
    const sample = (t: number) => t + 0.5 - jitter[0]
    const past = from
    const lifts = past
      ? inLockstep<Run, number>(
          speed ? program : BEFORE, // The plain shader runs where nothing moves.
          ['liftsOf'],
          bandReads({}, view),
          (run, x) => {
            const each = <T>(v: T) => Array<T>(ROWS).fill(v)
            const texels = [STEP * x, STEP * x + 1].map(sample)
            const grey = (at: (p: number) => number) =>
              each(Array<number>(3).fill((measureOf(at(texels[0])) + measureOf(at(texels[1]))) / 2))
            const held = (p: number) => {
              const pixel = Math.floor(p * RATIO)
              const kept = PIXELS.some(([x]) => x === pixel)
              return kept ? past.color.load([pixel, 3])[0] : scene(p)[0]
            }
            const moves = each([texels.some((p) => p >= side) ? speed : 0, 0])
            return run.liftsOf(
              grey((p) => scene(p)[0]),
              grey(held),
              moves,
            )[0]
          },
          BAND_LANES,
        )
      : Array<number>(TILE).fill(1)
    const { colours, last } = runImages({
      history: [RATIO * WIDTH, 8],
      render: [WIDTH, 4],
      scene,
      words: (c: readonly number[]) => [1, lifts[Math.min(Math.max(c[0] >> 1, 0), TILE - 1)], 0, 0],
      colour: scene(FIRST_PIXEL / RATIO),
      validity: 1,
      from,
      first: n,
      images: 1,
      pixels: PIXELS,
    })
    from = last
    colours[0].forEach((colour, i) => {
      const past = side - (FIRST_PIXEL + i + 1) / RATIO
      if (n > stops ? past >= 0.75 : (past - 2) / SPEED >= after)
        most = Math.max(most, Math.abs(measureOf(colour[0]) - measureOf(BED)))
    })
  }
  return most
}

test('an object that no depth edge marks leaves a pixel: the bed is back within two images, where it held the object past its box', () => {
  assert.notEqual(BEFORE, SHIPPED, 'the entry holds the rule')
  const [before, now] = [trailOf(BEFORE, 2), trailOf(SHIPPED, 2)]
  assert.ok(before > 4 * DISPLAY_STEP_ERROR, `without the rule: ${before}`)
  assert.ok(now <= DISPLAY_STEP_ERROR, `with it: ${now}`)
})

test('an object that stops leaves no trail in the images after, which tell nothing moves', () => {
  const [before, now] = [trailOf(BEFORE, 2, STOPS), trailOf(SHIPPED, 2, STOPS)]
  assert.ok(before > 4 * DISPLAY_STEP_ERROR, `without the rule: ${before}`)
  assert.ok(now <= DISPLAY_STEP_ERROR, `with it: ${now}`)
})

test('an object moves apart from what lies beside it; a view that turns, whose motion changes evenly, moves nothing apart', () => {
  type Apart = (own: number[], least: number[], most: number[]) => boolean
  const { movesApart } = shaderRun<{ movesApart: Apart }>(
    wgslSource(rejectShadingShader('rgba8unorm', ...SEEKS)),
    ['movesApart'],
    {},
  )
  assert.equal(movesApart([0, 0], [0, 0], [SPEED, 0]), true, 'the bed beside the stone')
  assert.equal(movesApart([SPEED, 0], [0, 0], [SPEED, 0]), true, 'the stone beside the bed')
  assert.equal(movesApart([0, -1], [0, -1], [0, 0]), true, 'either way')
  assert.equal(movesApart([0, 0], [0, 0], [0, 0]), false, 'nothing moves')
  assert.equal(movesApart([9, -3], [8.5, -3.5], [9.5, -2.5]), false, 'the view turns')
  // The motions are held in 16 bits, coarser as they grow: their rounding is no object's.
  const half = (v: number) => halfRound(v)
  for (const speed of [40, 128, 300])
    for (let i = 0; i < 200; i++) {
      const at = speed * (1 + 0.003 * i)
      const three = [at, at - 0.02, at + 0.02].map((v) => [half(v), 0])
      assert.equal(movesApart(three[0], three[1], three[2]), false, `${at} pixels an image`)
    }
})
