// A row lifted by a coplanar layer must stay over a row of the same plane at every pixel, its own triangulation's however the
// rasterizer interpolates it (`visLayerKey`, `VIS_KEY_WGSL`). Two sheets crossed in one plane at 0.2 and 0.4 rad parted by up to
// 21 units, the plane stepping 5779 units a pixel (`coplanar-order.gpu.ts`): the 16 units of a layer alone lost 7418 of the
// overlap's 19021 pixels to the lower sheet. A layer adds a share of the pixel's depth step, as a hardware depth bias's slope term.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { DEPTH_LAYER_BIAS_UNITS } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { VIS_KEY_WGSL } from './pixelWgsl.ts'

const run = shaderRun<{ visLayerKey(depth: number, bias: number, slope: number): number }>(
  wgslModule(VIS_KEY_WGSL),
  ['visLayerKey'],
  {},
)
const bits = (depth: number) => new Uint32Array(new Float32Array([depth]).buffer)[0]

test('a layer lifts a tilted plane past the units two of its triangulations part by; none on layer 0, none on a square-on face', () => {
  // The measured sheet: its depth near 0.0218, its step 5779 units a pixel, the lower sheet's
  // pixel up to 21 units nearer than the upper's own.
  const depth = new Float32Array([0.0218])[0]
  const unit = new Float32Array([
    new Float32Array(new Uint32Array([bits(depth) + 1]).buffer)[0] - depth,
  ])[0]
  const slope = 5779 * unit
  const lower = bits(depth) + 21
  assert.ok(
    run.visLayerKey(depth, DEPTH_LAYER_BIAS_UNITS, slope) > lower,
    'layer 1 over the lower sheet',
  )
  assert.equal(run.visLayerKey(depth, 0, slope), bits(depth), 'layer 0 raised by nothing')
  assert.equal(
    run.visLayerKey(depth, DEPTH_LAYER_BIAS_UNITS, 0),
    bits(depth) + DEPTH_LAYER_BIAS_UNITS,
    'square-on: the layer units alone',
  )
  // Two layers stack: each adds as much.
  const one = run.visLayerKey(depth, DEPTH_LAYER_BIAS_UNITS, slope) - bits(depth)
  assert.equal(run.visLayerKey(depth, 2 * DEPTH_LAYER_BIAS_UNITS, slope) - bits(depth), 2 * one)
})
