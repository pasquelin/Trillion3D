// The validity a texel keeps beside texels that restart (#1598). The history update holds a history
// to its box as far as the lift says and drops its validity as far as the clamp's raise says, both
// the 3×3 least of the lift's medians (`measureRejection`, `outputsText`, `rejectionWgsl.ts`). A
// texel that restarts measures a history no texel takes — the mover it no longer shows —, so its
// median is low: taken by the far texel of a trailing edge, beside the texels the mover uncovered,
// it dropped that texel's validity, and the edge its history held, brought along the mover's motion
// and held whole to its box (its lift none at the moving edge), gave way to this image's samples.
// Where the lift is none the raise leaves the restarting texels out; where the update keeps some of
// the history past its box it takes them as before, and the lift takes them wherever. The entry's
// own text from the histories held to each other to the lift and the raise its words store, in 32
// and 16 bits (the 16-bit program's arithmetic in double precision), the lanes of a band of the
// tile in lockstep, the field alike down it.
// Mutants, each red here: the restarting texels' medians given to the raise
// (`select(measured.liftMedian[r],${F}(1.0),isRestarted(word[r]))` → `measured.liftMedian[r]`): the
// trailing edge's validity drops; given it nowhere the lift is some (`lift<=0.0&&` taken out): a
// history kept past its box keeps its validity beside a restart; taken out of the lift too
// (`min(clampBlend[r],min(` → `min(leastKept[r].y,min(`): the lift beside them is whole; the raise
// the texel's own median (`leastKept[r].y,whole` → `kept[r].y,whole`): where nothing restarts it is
// not the lift's measure.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { DISPLAY_STEP_ERROR } from './colorSpaceWgsl.ts'
import { LANE_ROWS_GUARANTEED as ROWS, REJECT_SHADING_OVERSCAN } from './rejectionNetworkWgsl.ts'
import { inLockstep, TILE } from './rejectionNetwork.fixture.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { REPROJECT_BITS } from './reprojectWgsl.ts'

/** The text of `program` that `pattern` matches, its comments taken out. */
function regionOf(program: string, pattern: RegExp) {
  const found = pattern.exec(program)
  assert.ok(found, `the entry holds ${pattern}`)
  return found[0].replace(/\/\/[^\n]*/g, '')
}
/** The rejection of the last image's history, from the histories held to each other on. */
const HOLD =
  /let boxes=minMaxPairW3\(exposedInput,exposedHistory\);[\s\S]*?let measured=measureRejection\([^;]*\);/
/** The edges' and the medians' 3×3 least, and the lift and the raise the words store. */
const WORDS = /var kept:PxW2;[\s\S]*?raises\[r\]=select\([^\n]*\n \}/

/** The shipped program, with its entry's text from the held histories to the words' lift and raise
 *  a function of its own (`worded`): no flicker error, nothing relaxed, nothing resurrected, no
 *  layer astray, the history's edge whole. */
function programOf(half: boolean) {
  const program = wgslSource(rejectShadingShader('rgb10a2unorm', half))
  const F = half ? 'f16' : 'f32'
  const of = (T: string) => `array<${T},${ROWS}>`
  return `${program}
struct Worded{lift:${of(F)},raise:${of(F)},clampBlend:${of(F)}}
fn worded(exposedInput:PxW3,exposedHistory:PxW3,word:${of('u32')},nearMoves:${of('bool')})->Worded{
 var cellError:${of(F)};var relax:${of(F)};let relaxing=false;
 var resurrect:${of('bool')};var other:${of('vec4f')};var guide:${of('vec4f')};var astray:${of(F)};
 for(var r=0;r<${ROWS};r++){guide[r]=vec4f(1.0);}
${regionOf(program, HOLD)}
 var clampBlend=measured.clampBlend;
${regionOf(program, WORDS)}
 return Worded(lifts,raises,clampBlend);
}`
}

/** The 16-bit program's types, run in double precision. */
const SIXTEEN = {
  f16: builtins.f32,
  vec2h: builtins.vec2f,
  vec3h: builtins.vec3f,
  vec4h: builtins.vec4f,
}
const PROGRAMS = [
  { name: '32 bits', program: programOf(false), scope: {} },
  { name: '16 bits', program: programOf(true), scope: SIXTEEN },
]

/** The background lit and the mover dark in the measurement space, a grey each; the contrast. */
const LIT = 0.36
const DARK = 0.04
const C = LIT - DARK
const Q = DISPLAY_STEP_ERROR
/** The mover's first column; the texels it uncovered, which it covered the last image; the far
 *  texel of its trailing edge between them, its history the edge's far side brought along. */
const MOVER = 18
const UNCOVERED = [15, 16]
const FAR = 17
const inputAt = (x: number) => (x >= MOVER ? DARK : LIT)
const historyAt = (x: number) => (x >= MOVER || UNCOVERED.includes(x) ? DARK : LIT)

/**
 * The lift and the raise of the far texel's 3×3, derived. The history less the input is −C on the
 * uncovered texels, none else; blurred, −3C/4 over them and −C/4 beside. The far texel's filtered
 * input box spans the edge, from `DARK + C/4` to `LIT`, its offset −C/4 from its centre `LIT − C/4`
 * within it: its share whole, and so the mover's. The uncovered texel beside it, its box from
 * `LIT − C/4` to `LIT`, lies past it by `C/2 − 2Q` against `3C/4` (the clamp error twice the
 * display's step `Q`): a share of `1/3 + 8Q/3C`. Alike down the band, a median is the middle of
 * three columns' shares: the far texel's is whole, its uncovered neighbour's that share — the least
 * of the far texel's three.
 */
const KEPT = 1 / 3 + (8 * Q) / (3 * C)

type Worded = { lift: number[]; raise: number[]; clampBlend: number[] }
type Run = {
  worded: (input: number[][], history: number[][], word: number[], near: boolean[]) => Worded
}
/** A column's words: the lift, the raise and the 3×3 least of the lift's medians. */
type Column = { lift: number; raise: number; clampBlend: number }

/** A place of the tile held within the band's rows and the tile's columns: its cell. */
function cellOf(x: number, y: number, s: number) {
  const row = Math.min(Math.max(y, 0), ROWS - 1)
  const column = Math.min(Math.max(x, 0), TILE - 1)
  return s * TILE * TILE + row * TILE + column
}

/** Whether the uncovered texels restart, and which texel took the motion of the mover beside it. */
interface Case {
  readonly restarts: boolean
  readonly nearer?: number
}

/** The words of each column of a band of the tile, alike down it: its lanes run together, the
 *  network's rows read within the band's. Every texel's reprojection edge is whole. */
function columnsOf(program: string, scope: object, at: Case) {
  const view = { params: [0, 0, 0, 0], quality: [0, 0, 0, 0], layers: [0, 0, 0, 0] }
  const noError = (m: number[]) => m.map(() => 0)
  const reads = { ...scope, view, guideError: noError, networkAt: cellOf }
  const lanes = Array.from({ length: TILE }, (_, x) => ({ x, row: 0 }))
  const each = <T>(v: T) => Array<T>(ROWS).fill(v)
  const measure = (run: Run, x: number): Column => {
    const restarts = at.restarts && UNCOVERED.includes(x)
    const word = (255 << 8) | (restarts ? REPROJECT_BITS.disoccluded : 0)
    const found = run.worded(
      each([inputAt(x), inputAt(x), inputAt(x)]),
      each([historyAt(x), historyAt(x), historyAt(x)]),
      each(word),
      each(x === at.nearer),
    )
    for (const rows of [found.lift, found.raise, found.clampBlend]) {
      assert.ok(
        rows.every((v) => v === rows[0]),
        `column ${x}: rows alike`,
      )
    }
    return { lift: found.lift[0], raise: found.raise[0], clampBlend: found.clampBlend[0] }
  }
  return inLockstep<Run, Column>(program, ['worded'], reads, measure, lanes)
}

/** The columns a workgroup writes. */
const FIRST = REJECT_SHADING_OVERSCAN
const INNER = Array.from({ length: TILE - 2 * FIRST }, (_, k) => k + FIRST)
const near = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual}, derived ${expected}`)

test('the far texel of a trailing edge, held whole to its box beside the texels the mover uncovered, keeps its validity: they give it none of their measure', () => {
  for (const { name, program, scope } of PROGRAMS) {
    const found = columnsOf(program, scope, { restarts: true, nearer: FAR })
    assert.equal(found[FAR].lift, 0, `${name}: its lift none, beside the moving edge`)
    assert.equal(found[FAR].raise, 1, `${name}: its own and the mover's medians, whole`)
    // Were they a history some texel may take, their measure would drop it as before.
    const taken = columnsOf(program, scope, { restarts: false, nearer: FAR })
    near(taken[FAR].raise, KEPT, `${name}, no restart: the raise`)
  }
})

test('where the update keeps some of the history past its box, a restart beside it drops the validity as before; the lift takes it wherever', () => {
  for (const { name, program, scope } of PROGRAMS) {
    const restarting = columnsOf(program, scope, { restarts: true })
    const not = columnsOf(program, scope, { restarts: false })
    near(restarting[FAR].lift, KEPT, `${name}: the far texel's lift`)
    for (const x of INNER) {
      assert.equal(restarting[x].lift, not[x].lift, `${name}, column ${x}: the lift`)
      assert.equal(restarting[x].raise, not[x].raise, `${name}, column ${x}: the raise`)
    }
  }
})

test('where no texel restarts the raise is the lift’s measure, bit for bit, and the words store the lift and the raise', () => {
  for (const { name, program, scope } of PROGRAMS) {
    for (const nearer of [FAR, undefined]) {
      const found = columnsOf(program, scope, { restarts: false, nearer })
      for (const x of INNER) {
        assert.equal(found[x].raise, found[x].clampBlend, `${name}, column ${x}`)
      }
    }
  }
  const shipped = wgslSource(rejectShadingShader('rgb10a2unorm'))
  assert.match(shipped, /,lifts\[r\]-[\d.e-]+,[\d.e-]+-raises\[r\]\)/)
})
