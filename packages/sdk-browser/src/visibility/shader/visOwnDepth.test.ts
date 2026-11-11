// #1568: on a device without the 64-bit atomic maximum, a slot of coplanar layer 0 draws with the stage whose depth is the
// rasterizer's own (`VIS_OWN_DEPTH_FRAGMENT`): it writes the identifier alone, so the GPU tests a fragment before it runs. Its key
// on layer 0, `visKey(z, 0)`, must be the depth the fixed function writes, the bits of `z` in [0, 1] — run here from the shipped
// text (`shaderRun`); the image it draws is proved on the device (`tests/gpu/visibility/own-depth.gpu.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { functionsOf } from '../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { VIS_KEY_WGSL } from '../raster/pixelWgsl.ts'
import { VIS_OWN_DEPTH_FRAGMENT, visShader } from './visWgsl.ts'
import { VIS_SHADER } from './visShader.fixture.ts'

test('the own-depth stage cuts as the stage that writes its depth, writes the identifier alone, and only without the 64-bit word', () => {
  const stage = functionsOf(VIS_SHADER, [VIS_OWN_DEPTH_FRAGMENT]).replace(/\s+/g, '')
  const keyed = functionsOf(VIS_SHADER, ['vis_hiz_fs']).replace(/\s+/g, '')
  const footprint = 'if(MASKED){gx=dpdx(in.tc.xy);gy=dpdy(in.tc.xy);}'
  const keep = 'if(MASKED&&!maskKeep(page,in.tc.xy,in.tc.z,gx,gy)){'
  for (const text of [stage, keyed]) assert.ok(text.includes(footprint) && text.includes(keep))
  assert.ok(stage.includes('->@location(0)u32{') && stage.includes('returnvisLeftId();}'))
  assert.ok(stage.endsWith('returnin.id;}'), stage)
  for (const word of ['frag_depth', 'VisOut', 'visKey', 'depthBias', 'offsetDepth'])
    assert.ok(!stage.includes(word), word)
  assert.ok(!visShader({ wide: true }).includes(VIS_OWN_DEPTH_FRAGMENT))
})

test('on layer 0 the depth key is the depth’s own bits, the depth the rasterizer writes', () => {
  const { visKey } = shaderRun<{ visKey(depth: number, bias: number): number }>(
    wgslModule(VIS_KEY_WGSL),
    ['visKey'],
    {},
  )
  const bits = new Uint32Array(1),
    float = new Float32Array(bits.buffer)
  // The ends, the smallest steps from them, and a sweep of the range.
  const depths = [0, 1, 2 ** -149, Math.fround(1 - 2 ** -24), 0.5, 0.25]
  for (let k = 0; k < 4096; k++) depths.push(Math.fround(k / 4096 + 1 / 8192))
  for (const z of depths) {
    float[0] = z
    assert.equal(visKey(z, 0), bits[0], `depth ${z}`)
  }
})
