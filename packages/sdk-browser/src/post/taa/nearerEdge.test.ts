// A slow mover keeps no light rim either (#1598): at a depth edge whose nearer surface moves on
// screen, however slowly — a texel beside a nearer surface whose velocity it took (the velocity
// pass's offset mark, `REPROJECT_BITS.nearer`) —, the shading rejection gives the history's edge as
// none, so the lift its 3×3 takes is none and the history update holds the history to its box:
// the street's light the Catmull-Rom read carries across a slow car's silhouette image after image,
// which the lift let past the box at a few tenths of a pixel an image (its edge then near 1), is
// clamped on the car's inner pixels, while those that straddle the silhouette keep both surfaces
// in their box. A still image — every vector none — is the one it was, bit for bit. Run in
// JavaScript from the shipped text.
// Mutants, each red here: the bit not written (`select(0u,64u,hasOffset)` taken out of the
// reprojection's word: `reprojectKernel.test.ts` reds too); `nearerMoves` reading no bit (a plain
// moving texel loses its lift) or no motion (a still depth edge loses it); the edge kept whatever
// the edge's motion (`keptEdge` without `nearMoves`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { REPROJECT_BITS, reprojectShader } from './reprojectWgsl.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'

const REJECT = wgslSource(rejectShadingShader('rgba8unorm'))

/** A render grid of 100 texels a side: a render pixel is 0.02 in device units. */
const SIDE = 100
const pixels = (px: number) => [(2 * px) / SIDE, 0]

test('a depth edge whose nearer surface moves on screen, however slowly, is told apart: no other texel is', () => {
  const { nearerMoves } = shaderRun<{ nearerMoves: (word: number, vector: number[]) => boolean }>(
    REJECT,
    ['nearerMoves'],
    { view: { render: [SIDE, SIDE, 1 / SIDE, 1 / SIDE] } },
  )
  const { nearer, disoccluded, animated, filled } = REPROJECT_BITS
  const edge = 128 << 8
  assert.equal(nearerMoves(nearer | edge, pixels(0.1)), true, 'a tenth of a pixel an image')
  assert.equal(nearerMoves(nearer, pixels(-1)), true, 'a pixel, either way')
  assert.equal(nearerMoves(nearer, pixels(0)), false, 'a still edge')
  assert.equal(nearerMoves(nearer, pixels(0.01)), false, 'under the least motion')
  for (const word of [0, disoccluded | animated | filled, 255 << 8])
    assert.equal(nearerMoves(word, pixels(1)), false, `no depth edge (word ${word})`)
})

test("the reprojection writes the bit from the velocity pass's offset mark, and the rejection gives a moving depth edge's history edge as none before its 3×3 minimum", () => {
  assert.match(
    wgslSource(reprojectShader('rgba16float')),
    /let hasOffset=\(mark\.r&0x80u\)!=0u;[\s\S]*\|select\(0u,64u,hasOffset\);/,
  )
  assert.match(REJECT, /nearMoves\[r\]=nearerMoves\(word\[r\],followed\.vector\);/)
  const kept = REJECT.indexOf('let keptEdge=select(guide[r].a,f32(0.0),nearMoves[r]);')
  const least = REJECT.indexOf('let leastKept=min3x3W2(kept);')
  assert.ok(kept > 0 && least > kept, 'the edge given before the minimum takes it')
  assert.match(REJECT, /kept\[r\]=vec2f\(keptEdge,[^;]*\);/)
  assert.match(REJECT, /historyEdge\[r\]=leastKept\[r\]\.x;/)
  // The lift is the least of the edges and the clamp's blend, as it was.
  assert.match(
    REJECT,
    /var lift=select\(min\(clampBlend\[r\],min\([^;]*edge[^;]*,historyEdge\[r\]\)\),0\.0,reset\);/,
  )
})
