// #1568: on a device without the 64-bit atomic maximum, a slot of coplanar layer 0 draws with the stage that writes no depth
// (`VIS_OWN_DEPTH_FRAGMENT`): it writes the identifier alone, so the GPU tests a fragment before it runs, the rasterizer's own depth
// standing for the key `visKey(z, 0)`, the bits of `z` in [0, 1] — run here from the shipped text (`shaderRun`). On the device the
// rasterizer's depth is within one unit in the last place of the fragment's `z`, the identifiers the same but where two surfaces of
// one plane with no layer between them fight, as they did before (`tests/gpu/visibility/own-depth.gpu.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { functionsOf } from '../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { VIS_KEY_WGSL } from '../raster/pixelWgsl.ts'
import { VIS_FRAGMENT, VIS_OWN_DEPTH_FRAGMENT, visShader } from './visWgsl.ts'
import { VIS_SHADER } from './visShader.fixture.ts'

test("the own-depth stage cuts by the stage that writes its depth's one cut, writes the identifier alone, and only without the 64-bit word", () => {
  const flat = (code: string, name: string) => functionsOf(code, [name]).replace(/\s+/g, '')
  for (const clipping of [undefined, 'pixel'] as const) {
    const code = visShader({ clipping })
    const [stage, keyed, cut] = [VIS_OWN_DEPTH_FRAGMENT, VIS_FRAGMENT, 'visCut'].map((name) =>
      flat(code, name),
    )
    // Both stages begin with the one cut, which alone takes the footprint, tests the plane and the cutout.
    assert.ok(stage.includes('->@location(0)u32{if(!visCut(in).kept){returnvisLeftId();}'), stage)
    assert.ok(keyed.includes('->VisOut{letcut=visCut(in);if(!cut.kept){returnvisLeft();}'), keyed)
    for (const text of [stage, keyed])
      for (const word of ['dpdx', 'maskKeep', 'in.clip']) assert.ok(!text.includes(word), word)
    const footprint = cut.indexOf('if(MASKED){gx=dpdx(in.tc.xy);gy=dpdy(in.tc.xy);}')
    const keep = cut.indexOf(
      'if(MASKED&&!maskKeep(page,in.tc.xy,in.tc.z,gx,gy)){returnVisCut(false,gx,gy,slope);}',
    )
    assert.ok(footprint >= 0 && footprint < keep, cut)
    // Cutting by pixel, the pixel behind the plane leaves after the footprint, while the quad still runs.
    const plane = cut.indexOf('if(in.clip<0.0){returnVisCut(false,gx,gy,slope);}')
    assert.equal(plane > footprint && plane < keep, clipping === 'pixel', cut)
    assert.ok(stage.endsWith('returnin.id;}'), stage)
    for (const word of ['frag_depth', 'VisOut', 'visKey', 'depthBias', 'offsetDepth'])
      assert.ok(!stage.includes(word), word)
  }
  assert.ok(!visShader({ wide: true }).includes(VIS_OWN_DEPTH_FRAGMENT))
  assert.ok(VIS_SHADER.includes(VIS_OWN_DEPTH_FRAGMENT))
})

test('on layer 0 the depth key is the depth’s own bits', () => {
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
