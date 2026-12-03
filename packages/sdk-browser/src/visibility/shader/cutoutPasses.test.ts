// The cutout as the camera's passes hold it: the alpha read across a pixel finer than its texels at
// a point of the pixel's own, the threshold as hard; the graph masks each raster is made with; the
// dither a masked material asks of the session's passes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maskKeepWgsl } from './pageWgsl.ts'
import { maskAlphaWgsl } from '../../materials/virtual/wgsl.ts'
import { visShader } from './visWgsl.ts'
import { ENGINE_SHADERS } from '../../gpu/core/engineShaders.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { SAMPLE_TRANSFORMED } from '../../materials/texture/sampling.ts'
import { cameraMasks } from './maskSets.ts'
import { NO_RASTERS } from '../../materials/graph/graphRasters.ts'

// Behaviour: the camera's cutout reads at the noise's point across a pixel that spans more than two
// texels a side (\`maskAlphaWgsl\`, \`maskKeepWgsl\`), the whole pixel from four, its own point
// otherwise, the residency bias left out, a transformed map by its footprint's level. The noise is the
// blue noise's of the image less a half each way, none without the pixel, the noise or a temporal pass.
test('a pixel that spans fine texels cuts at the blue noise’s point across it, the threshold hard', () => {
  const read: number[][] = [],
    measured: number[][] = []
  const camera = (lod: number, sampling = 0) =>
    shaderRun<{ maskAlpha: (...args: unknown[]) => number }>(maskAlphaWgsl(false), ['maskAlpha'], {
      uni: { mipBias: -1 },
      colorSlot: () => ({ size: [64, 64], last: 6, bias: 2, sampling }),
      colorUvTransform: () => [
        [8, 0],
        [0, 8],
        [0, 0],
      ],
      atlasLod: (px: number[]) => (measured.push(px), lod),
      slotLod: () => 0,
      maskNoise: () => [0.25, -0.25],
      colorSampleAt: (_s: unknown, uv: number[]) => (read.push(uv), [0, 0, 0, 0.75]),
      colorSampleSampled: (_slot: number, _s: unknown, uv: number[]) => (
        read.push(uv),
        [0, 0, 0, 0.75]
      ),
    })
  const at = (lod: number, sampled = false, sampling = 0) => {
    read.length = 0
    measured.length = 0
    const alpha = camera(lod, sampling).maskAlpha(
      3,
      [0.5, 0.5],
      [0.01, 0],
      [0, 0.02],
      sampled,
      [10.5, 4.5],
    )
    assert.equal(alpha, 0.75)
    return read[0]!.map((v) => +v.toFixed(6))
  }
  assert.deepEqual(at(3), [0.5025, 0.495], 'a quarter of a pixel each way, the noise’s')
  assert.deepEqual(at(1.5), [0.50125, 0.4975], 'half as far halfway')
  assert.deepEqual(at(0.5), [0.5, 0.5], 'a texel that covers half the pixel: its own point')
  // The level of the derivatives alone, the residency bias (2) left out; the render pixel's own
  // (twice the derivatives at the half-size offset), through the map's transform where it has one.
  at(3)
  assert.deepEqual(measured[0], [1.28, 0], 'the render pixel in texels, no bias')
  at(3, true, SAMPLE_TRANSFORMED)
  assert.deepEqual(measured[0], [10.24, 0], 'through the transform')
  const keep = maskKeepWgsl(maskAlphaWgsl(false), cameraMasks(NO_RASTERS))
  const noise = (bound: number) =>
    shaderRun<{ maskNoise: (pixel: number[]) => number[] }>(keep, ['maskNoise'], {
      graphFrame: { clock: [0, 0, 0, 0], eye: [0, 0, 0, bound], before: [0, 0, 0], frame: 5 },
      blueNoiseVec2: () => [0.75, 0.25],
    }).maskNoise
  assert.deepEqual(noise(2)([10.5, 4.5]), [0.25, -0.25])
  assert.deepEqual(noise(2)([-1, -1]), [0, 0], 'no pixel (the dicing): its own point')
  assert.deepEqual(noise(1)([10.5, 4.5]), [0, 0], 'no temporal pass to average it: its own point')
  assert.deepEqual(noise(0)([10.5, 4.5]), [0, 0], 'no blue noise bound: its own point')
})

test('every raster holds the graph masks it is made with, and none holds them otherwise', () => {
  const names = [
    'VIS_MASKED',
    'VIS_MASKED_CLIP_PIXEL',
    'RASTER_MASKED',
    'TESSELLATION_DICE_MASKED',
    'PAGED_SHADOW_RENDER_RASTER_MASKED',
    'PAGED_SHADOW_TESSELLATION_DICE_MASKED_GRAPH',
  ]
  for (const name of names) {
    const text = ENGINE_SHADERS[name]!
    assert.match(text, /fn maskGraphValue\(m:Material,uv:vec2f,ddx:vec2f,ddy:vec2f\)->f32/, name)
    assert.match(
      text,
      /switch\(head\.x\)\{\s*case \d+u:\{return maskGraph_\w+\(m\.graph-1u,m\.cut,uv,ddx,ddy\);\}/,
      name,
    )
  }
  // The passes that cut pixels and have the blue noise give the pixel and dither; the dicing and the
  // shadow patches judge a point, whose stage sees no noise.
  const dithered =
    /if\(m\.graph!=0u\)\{return maskDithered\(m,maskGraphValue\(m,uv,ddx,ddy\),pixel\)>=0\.0;\}/
  const plain = /if\(m\.graph!=0u\)\{return maskGraphValue\(m,uv,ddx,ddy\)>=0\.0;\}/
  for (const name of [
    'VIS_MASKED',
    'VIS_MASKED_CLIP_PIXEL',
    'RASTER_MASKED',
    'PAGED_SHADOW_RENDER_RASTER_MASKED',
  ])
    assert.match(ENGINE_SHADERS[name]!, dithered, name)
  for (const name of ['TESSELLATION_DICE_MASKED', 'PAGED_SHADOW_TESSELLATION_DICE_MASKED_GRAPH'])
    assert.match(ENGINE_SHADERS[name]!, plain, name)
  assert.ok(
    ENGINE_SHADERS.VIS_MASKED!.includes('maskKeepAt(page,in.tc.xy,in.tc.z,gx,gy,in.position.xy)'),
  )
  assert.match(
    ENGINE_SHADERS.RASTER_MASKED!,
    /maskKeepAt\(page,tc\.xy,tc\.z,ddx,ddy,vec2f\(pixel\)\+vec2f\(0\.5\)\)/,
  )
  // The shadow raster gives the map's virtual pixel, which the dither is read at.
  assert.match(
    ENGINE_SHADERS.PAGED_SHADOW_RENDER_RASTER_MASKED!,
    /maskKeepAt\(pages\[in\.row\],in\.uv,1\.0,gx,gy,pagedShadowRenderMapPixel\(in\.clip,pagedShadowRenderWindowMip\(in\.window\)\)\)/,
  )
  assert.match(
    ENGINE_SHADERS.TESSELLATION_DICE_MASKED!,
    /return maskKeep\(page,uv\*at\.b,dot\(alpha,at\.b\),vec2f\(m\),vec2f\(m\)\);/,
  )
  // A diced vertex whose mask is below zero is as one behind the camera: the micro-triangles that
  // use it are not drawn.
  assert.match(
    ENGINE_SHADERS.TESSELLATION_DICE_MASKED!,
    /let kept=!masked\|\|dicedKept\([^\n]*\n\s*usable\[v\]=select\(0u,1u,kept&&\(item\.near!=0u\|\|\(clip\.w>0\.0&&sub\.z<=1\.0\)\)\);/,
  )
  for (const name of [
    'VIS_SHADER',
    'RASTER',
    'TESSELLATION_DICE',
    'PAGED_SHADOW_RENDER_RASTER',
    'PAGED_SHADOW_TESSELLATION_DICE',
  ])
    assert.doesNotMatch(ENGINE_SHADERS[name]!, /maskGraph|maskKeepAt/, name)
  // The camera's passes read a texture at the render pixel's footprint, the shadows' at no offset.
  assert.match(ENGINE_SHADERS.VIS_MASKED!, /let stepX=ddx\*exp2\(-uni\.mipBias\);/)
  assert.match(ENGINE_SHADERS.PAGED_SHADOW_RENDER_RASTER_MASKED!, /let stepX=ddx\*1\.0;/)
})

test('the session’s camera passes carry the dither whatever graphs they hold: a masked material asks it', () => {
  const text = visShader({ masks: cameraMasks(NO_RASTERS) })
  assert.match(text, /fn maskDithered\(m:Material,value:f32,pixel:vec2f\)->f32/)
  assert.match(text, /maskKeepAt\(page,in\.tc\.xy,in\.tc\.z,gx,gy,in\.position\.xy\)/)
  assert.doesNotMatch(text, /maskGraphValue/, 'and no graph function when it holds no graph')
})

test('a raster of a session that draws copies gives a mask that reads a copy the drawn cluster’s words, and no other mask', () => {
  for (const name of ['RASTER_MASKED_COPIES', 'RASTER_MASKED_SHADOW_COPIES']) {
    const text = ENGINE_SHADERS[name]!
    assert.match(
      text,
      /if\(m\.graph!=0u\)\{if\(maskReadsCopy\(m\)\)\{instanceMask\(page\);\}return /,
      name,
    )
    assert.match(
      text,
      /fn maskReadsCopy\(m:Material\)->bool\{\s*let id=materialGraphHead\(m\.graph\)\.x;\s*return id==\d+u;/,
      name,
    )
  }
  for (const name of ['VIS_MASKED', 'RASTER_MASKED', 'PAGED_SHADOW_RENDER_RASTER_MASKED'])
    assert.doesNotMatch(ENGINE_SHADERS[name]!, /instanceMask|maskReadsCopy|mgInstance/, name)
})
