// The frame a texel may be resurrected from is read, and the texels closer to it found, only in a tile
// of the shading rejection where some written texel is rejected below `NOT_GOOD_ENOUGH` (#1598): a
// texel is worth resurrecting only so (`worth`, `resurrectText`), so elsewhere no texel is
// resurrected whatever the frame holds, and the tile reads none of it — its guide and the reprojection
// to it a texel, and two exchanges. Where one texel is so rejected, every texel of the tile reads the
// frame and the texels closer to it are those the 3×3 count finds, as before.
// The shipped text of that stage, run over a band of lanes in lockstep, alike down the band.
// Mutants, each red here, in `rejectionWgsl.ts`: `s/if\(anyThread\(rejectedSome\)\)\{/if(true){/`
// (the frame read in every tile);
// `s/rejectedSome=rejectedSome\|\|\(blend\[r\]<\$\{wgslF32\(NOT_GOOD_ENOUGH\)\}&&inner\[r\]\);/rejectedSome=false;/`
// (none read where a texel is rejected).
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { LANE_ROWS_GUARANTEED as ROWS, REJECT_SHADING_OVERSCAN } from './rejectionNetworkWgsl.ts'
import { inLockstep, TILE } from './rejectionNetwork.fixture.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'

const PROGRAM = wgslSource(rejectShadingShader('rgba8unorm'))
const GATE = /var rejectedSome=false;[\s\S]*?(?=var worth=false;)/
  .exec(PROGRAM)![0]
  .replace(/\/\/[^\n]*/g, '')
const of = (T: string) => `array<${T},${ROWS}>`
const GATED = `${PROGRAM}
fn gatedCloser(blend:${of('f32')},inner:${of('bool')},exposedInput:PxW3,exposedHistory:PxW3)->${of('bool')}{
 var other:${of('vec4f')};var closer:${of('bool')};
 var pixel:${of('vec2i')};var closest:${of('vec2i')};var word:${of('u32')};
${GATE}
 return closer;
}`

type Gated = {
  gatedCloser: (
    blend: number[],
    inner: boolean[],
    input: number[][],
    history: number[][],
  ) => boolean[]
}

/** The input in the car's shadow, the last image's history the car, the frame's the shadow: every
 *  texel closer to the frame. Levels in the measurement space. */
const SHADED = 0.04,
  CAR = 0.6

/** Each lane's first row: whether its texel is closer to the frame, and how many times the frame's
 *  guide was read, the texel `rejected` (or none) rejected below `NOT_GOOD_ENOUGH`. */
function gated(rejected?: number) {
  let reads = 0
  const lanes = Array.from({ length: TILE }, (_, x) => ({ x, row: 0 }))
  const held = (v: number, top: number) => Math.min(Math.max(v, 0), top)
  const rows = <T>(v: T) => Array<T>(ROWS).fill(v)
  const closer = inLockstep<Gated, boolean>(
    GATED,
    ['gatedCloser'],
    {
      view: { params: [0, 0, 0, 0], quality: [0, 0, 0, 0] },
      networkAt: (x: number, y: number, s: number) =>
        s * TILE * TILE + held(y, ROWS - 1) * TILE + held(x, TILE - 1),
      resurrectedGuideAt: () => {
        reads++
        return [Math.sqrt(SHADED), Math.sqrt(SHADED), Math.sqrt(SHADED), 1]
      },
    },
    (run, x) => {
      const inner = x >= REJECT_SHADING_OVERSCAN && x < TILE - REJECT_SHADING_OVERSCAN
      return run.gatedCloser(
        rows(x === rejected ? 0.3 : 1),
        rows(inner),
        rows([SHADED, SHADED, SHADED]),
        rows([CAR, CAR, CAR]),
      )[0]
    },
    lanes,
  )
  return { closer, reads }
}

test('a tile that rejects no texel below NOT_GOOD_ENOUGH reads no frame to resurrect from and finds no texel closer to it', () => {
  const { closer, reads } = gated()
  assert.equal(reads, 0)
  assert.ok(closer.every((c) => !c))
})

test('a tile with one texel so rejected reads the frame at every texel and finds the texels closer to it', () => {
  const { closer, reads } = gated(14)
  assert.ok(reads >= TILE * ROWS, `${reads} reads`)
  assert.ok(
    closer.every((c) => c),
    'every texel, its 3×3 closer at nine',
  )
})
