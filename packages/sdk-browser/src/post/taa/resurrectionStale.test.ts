// The frame a texel may be resurrected from is measured as it stands against the image's own 3×3
// (#1598). A car driving away from a still view uncovers the kerb beside it, in its own shadow; the
// frame kept for resurrection is older, the car nearer then, its shadow elsewhere. Brought onto the
// image within the frame's own 3×3 first — as the reference brings the last image's history and the
// resurrected frame's —, a frame whose neighbours spanned the image's value, the kerb's dark line
// beside its lit face, measured as the image whatever its texel held: the lit face, or the old
// shadow's edge, was taken back, and the next image, its history rejected, took it back again — the
// old frame's specks along the kerb behind the car, image after image. A frame that holds the image
// is still resurrected.
// Run in JavaScript from the shipped text: the rejection of the last image's history and of the
// resurrected frame's, over a band of lanes in lockstep, the field alike down the band.
// Mutants, each red here: the frame brought onto the image again (`otherBoxes`, `otherInput`,
// `otherHistory` and `annihilateToGuideW3` back in the measure); the image held to the frame's 3×3
// (`measureRejection(exposedInput,exposedOther,exposedOther,…)`); the frame's history taken for the
// image's (`…,exposedInput,exposedInput,exposedInput,…`): the lit face is resurrected; the last
// image's history measured in the frame's place (`exposedHistory` for `exposedOther`): the frame that
// holds the kerb is not.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { LANE_ROWS_GUARANTEED as ROWS } from './rejectionNetworkWgsl.ts'
import { inLockstep, TILE } from './rejectionNetwork.fixture.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'

const PROGRAM = wgslSource(rejectShadingShader('rgba8unorm'))
/** The shipped text of a stage, its comments taken out. */
const stage = (pattern: RegExp) => pattern.exec(PROGRAM)![0].replace(/\/\/[^\n]*/g, '')
/** The rejection of the last image's history, and of the resurrected frame's. */
const LAST = stage(
  /let boxes=minMaxPairW3\(exposedInput,exposedHistory\);[\s\S]*?let measured=measureRejection\([^;]*\);/,
)
const OTHER = stage(/var exposedOther:PxW3;[\s\S]*?let fromOther=measureRejection\([^;]*\);/)
const MEASURED = `${PROGRAM}
struct BothBlends{last:array<f32,${ROWS}>,other:array<f32,${ROWS}>}
fn bothMeasured(exposedInput:PxW3,exposedHistory:PxW3,other:array<vec4f,${ROWS}>)->BothBlends{
 var cellError:array<f32,${ROWS}>;var relax:array<f32,${ROWS}>;let relaxing=false;
 var settled:array<bool,${ROWS}>;
${LAST}
${OTHER}
 return BothBlends(measured.blend,fromOther.blend);
}`

/** How much better the resurrected frame's rejection must be for a texel to be resurrected
 *  (`BETTER_BY`, `rejectionWgsl.ts`). */
const BETTER_BY = 0.1

/** Levels in the measurement space: the kerb in the car's shadow, lit, its dark line, the car. */
const SHADED = 0.04,
  LIT = 0.36,
  LINE = 0.01,
  CAR = 0.6
/** A level at each column of the band. */
type Field = (x: number) => number
/** The kerb lit, a dark line across it every third texel. */
const kerb: Field = (x) => (x % 3 === 2 ? LINE : LIT)

type Both = { last: number[]; other: number[] }
type Measures = {
  bothMeasured: (input: number[][], history: number[][], other: number[][]) => Both
}

/**
 * The blends of the last image's history and of the resurrected frame's at each texel across a band
 * of the tile's width, the image `image(x)`, the last image's history `last(x)` and the frame's
 * `frame(x)` at column `x` (in the measurement space), alike down the band: the band's lanes run
 * together, the network's rows read within the band's.
 */
function blendsOf(image: Field, last: Field, frame: Field) {
  const grey = (v: number) => [v, v, v]
  const column = (value: (x: number) => number[], x: number) =>
    Array.from({ length: ROWS }, () => value(x))
  const held = (v: number, top: number) => Math.min(Math.max(v, 0), top)
  const lanes = Array.from({ length: TILE }, (_, x) => ({ x, row: 0 }))
  return inLockstep<Measures, Both>(
    MEASURED,
    ['bothMeasured'],
    {
      view: { params: [0, 0, 0, 0], quality: [0, 0, 0, 0] },
      networkAt: (x: number, y: number, s: number) =>
        s * TILE * TILE + held(y, ROWS - 1) * TILE + held(x, TILE - 1),
    },
    (run, x) =>
      run.bothMeasured(
        column((at) => grey(image(at)), x),
        column((at) => grey(last(at)), x),
        // The frame's shading history, kept perceptual: the measurement space's square root.
        column((at) => [...grey(Math.sqrt(frame(at))), 1], x),
      ),
    lanes,
  ).map(({ last: l, other: o }) => ({ last: l[0], other: o[0] }))
}

test('a kerb uncovered in the shadow of the car that hid it takes back no frame of another time whose neighbours span its shade', () => {
  const blends = blendsOf(
    () => SHADED,
    () => CAR,
    kerb,
  )
  blends.forEach(({ last, other }, x) => {
    assert.ok(last < 0.5, `texel ${x}: the car's history rejected (${last})`)
    assert.ok(
      other - last <= BETTER_BY,
      `texel ${x}: the frame's ${kerb(x)} resurrected under the shadow (${other}, last ${last})`,
    )
  })
  assert.doesNotMatch(PROGRAM, /annihilateToGuideW3/)
})

test('a kerb uncovered as the frame holds it, lines and all, is resurrected', () => {
  const blends = blendsOf(kerb, () => CAR, kerb)
  blends.forEach(({ last, other }, x) => {
    assert.ok(last < 0.5, `texel ${x}: the car's history rejected (${last})`)
    assert.ok(
      other - last > BETTER_BY,
      `texel ${x}: the frame resurrected (${other}, last ${last})`,
    )
  })
})
