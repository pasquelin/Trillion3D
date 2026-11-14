// Where the reprojection field keeps a history pixel on its own render texel — off every depth
// edge, the boundary word of a texel that took no neighbour's vector —, the history update reads
// that texel's rejection once: the field's least and most of the two texels' words are then the
// texel's own, so the second read changed nothing and cost every pixel its fetches (three on the
// grid of 2 × 2) at every level that reprojects by the field. The update runs in JavaScript from
// the shipped text over a grid whose columns 2 and 5 take a neighbour's vector, one each way.
// Mutants, each red here: the second read made on every pixel again (the reads counted); never made
// (the pixels the field sends to a neighbour keep their own texel's words: their colours move).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { historySampleLaws } from './historyWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { SIDE, gridTexture } from './gridTexture.fixture.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'

type Texel = number[]
type Update = {
  resolve: (wg: number[], lane: number) => void
  encodeVector: (v: number[]) => number
  encodeReprojectionBoundary: (offset: number[], boundary: number[]) => number
  encodeReprojectionJacobian: (j0: number[], j1: number[]) => number
}

const SHIPPED = wgslSource(taaResolveShader())
const READ_ONCE =
  /var dilated=rejected;\s*if\(any\(dilatedAt!=at\)\)\{dilated=vec4f\(analysisAt\(dilatedAt\)\);\}/
/** The update as it was: the texel the field sends the pixel to read whatever it is. */
const READ_ALWAYS = SHIPPED.replace(READ_ONCE, 'let dilated=vec4f(analysisAt(dilatedAt));')
/** The update that never reads it. */
const READ_NEVER = SHIPPED.replace(READ_ONCE, 'let dilated=rejected;')

/** The columns whose texel took its right neighbour's vector, and its left one's. */
const TAKES_RIGHT = 2,
  TAKES_LEFT = 5
const LAWS = historySampleLaws(1)

/** The pass's uniform: the grid's sizes, the history's laws, the field on (`fraction.w`), the
 *  shading grid of step 1, no jitter; every other field none. */
const VIEW = new Proxy<Record<string, number[]>>(
  {
    viewport: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
    render: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
    analysisGrid: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
    history: [LAWS.samples, LAWS.hysteresis, LAWS.rejectedDrop, LAWS.movingDrop],
    fraction: [LAWS.speedInverse, 1, 0, 1],
    shadingStep: [1, 1, SIDE, SIDE],
    preExposure: [1, 1, 0, 0],
  },
  { get: (fields, name: string) => fields[name] ?? [0, 0, 0, 0] },
)

/** The analysis's words of texel (x, y): a rejection, a lift and a drop of their own, no bits. */
const wordsAt = ([x, y]: number[]): Texel => [0.3 + 0.08 * x, 0.9 - 0.07 * x, 0.05 * y, 0]

/** One image of `program` over the grid: the colours and validities it stored, and the texels it
 *  read the analysis of, a read each. */
function image(program: string) {
  const helpers = shaderRun<Update>(
    program,
    ['encodeVector', 'encodeReprojectionBoundary', 'encodeReprojectionJacobian'],
    {},
  )
  const own = helpers.encodeReprojectionBoundary([0, 0], [0, 1])
  const boundaryOf = (x: number) =>
    x === TAKES_RIGHT
      ? helpers.encodeReprojectionBoundary([1, 0], [0.5, 0])
      : x === TAKES_LEFT
        ? helpers.encodeReprojectionBoundary([-1, 0], [-0.5, 0])
        : own
  const jacobian = helpers.encodeReprojectionJacobian([0.1, 0], [0, 0.05])
  const vector = (x: number) => helpers.encodeVector([0.01 * x, -0.005 * x])
  const past = {
    color: gridTexture((x) => [0.2 + 0.05 * x, 0.4, 0.6 - 0.04 * x, 1]),
    validity: gridTexture(() => [1, 0, 0, 0]),
  }
  const next = { color: gridTexture(() => [0, 0, 0, 0]), validity: gridTexture(() => [0, 0, 0, 0]) }
  const read: string[] = []
  const { resolve } = shaderRun<Update>(program, ['resolve'], {
    view: VIEW,
    history: past.color,
    validityHistory: past.validity,
    historyResurrected: past.color,
    validityResurrected: past.validity,
    historySampler: {},
    historyOut: next.color,
    validityOut: next.validity,
    reprojected: gridTexture(() => [255 << 8, 0, 0, 0]),
    vectors: gridTexture((x) => [vector(x), 0, 0, 0]),
    boundary: gridTexture((x) => [boundaryOf(x), 0, 0, 0]),
    jacobian: gridTexture(() => [jacobian, 0, 0, 0]),
    sceneColorAt: ([x]: number[]) => [0.25 + 0.03 * x, 0.45, 0.55 - 0.02 * x, 1],
    analysisAt: (c: number[]) => {
      read.push(`${c[0]},${c[1]}`)
      return wordsAt(c)
    },
    textureSampleLevel: (t: ReturnType<typeof gridTexture>, _s: unknown, uv: number[]) =>
      t.sample(uv),
    textureStore: (t: ReturnType<typeof gridTexture>, p: number[], value: Texel) =>
      t.store(p, value),
  })
  for (let lane = 0; lane < SIDE * SIDE; lane++) resolve([0, 0, 0], lane)
  return { color: next.color.texels, validity: next.validity.texels, read }
}

test("off every depth edge the update reads a pixel's rejection once, its image the same bit for bit", () => {
  assert.notEqual(READ_ALWAYS, SHIPPED, 'the read the field makes is the text the mutants replace')
  const shipped = image(SHIPPED),
    always = image(READ_ALWAYS)
  assert.deepEqual(shipped.color, always.color)
  assert.deepEqual(shipped.validity, always.validity)
  // Every pixel its own texel's words; a second read where the field sends it to a neighbour alone.
  const twice = SIDE * 2
  assert.equal(always.read.length, 2 * SIDE * SIDE)
  assert.equal(shipped.read.length, SIDE * SIDE + twice)
  for (const y of [0, 3, SIDE - 1]) {
    const reads = (x: number) => shipped.read.filter((c) => c === `${x},${y}`).length
    // Its own pixel's read and the one of the pixel the field sends there.
    assert.equal(reads(TAKES_RIGHT + 1), 2, `(${TAKES_RIGHT}, ${y}) reads its right`)
    assert.equal(reads(TAKES_LEFT - 1), 2, `(${TAKES_LEFT}, ${y}) reads its left`)
  }
})

test("a pixel the field sends to a neighbour takes that neighbour's words", () => {
  const shipped = image(SHIPPED),
    never = image(READ_NEVER)
  for (const x of [TAKES_RIGHT, TAKES_LEFT])
    assert.notDeepEqual(shipped.color[3 * SIDE + x], never.color[3 * SIDE + x], `column ${x}`)
  for (let x = 0; x < SIDE; x++)
    if (x !== TAKES_RIGHT && x !== TAKES_LEFT)
      assert.deepEqual(shipped.color[3 * SIDE + x], never.color[3 * SIDE + x], `column ${x}`)
})
