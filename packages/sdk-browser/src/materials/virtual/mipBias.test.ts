import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderFunctions } from '../texture/shaderRule.fixture.ts'
import { TILE_POOL_WGSL } from './wgsl.ts'
import { atlasLodWgsl } from '../texture/samplingFootprint.ts'
import { TILE_REQUEST_WGSL } from './requestWgsl.ts'
import { tileKindWgsl } from './kindWgsl.ts'
import { upscaleMipBias } from '../../post/taa/jitter.ts'
import { type WgslSource, wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { dotVector2 } from '../../../../math/src/vector/vector.fixture.ts'

type Vec = { x: number; y: number }
type Lod = { atlasLod: (px: Vec, py: Vec) => number }

/** The body of the WGSL function `name` in `source`, from its header to the next one. */
const body = (input: WgslSource, name: string) => {
  const source = wgslSource(input)
  const start = source.indexOf(`fn ${name}(`)
  assert.ok(start >= 0, `no function ${name}`)
  return source.slice(start, source.indexOf('\nfn ', start + 1))
}

// A frame drawn below the display reads its textures at the display's texel density.
test('every texture level, read or asked, adds the frame offset: zero at native size', () => {
  const dot = (a: Vec, b: Vec) => dotVector2([a.x, a.y], [b.x, b.y])
  const lodAt = (bias: number) =>
    shaderFunctions<Lod>(atlasLodWgsl('bias'), ['atlasLod'], { dot, log2: Math.log2, bias })
      .atlasLod
  // A footprint of four texels per render pixel: level 2 without a temporal resolve, at any size.
  const px = { x: 4, y: 0 },
    py = { x: 0, y: 4 }
  assert.equal(lodAt(upscaleMipBias(3456, 3456, false))(px, py), 2)
  assert.equal(lodAt(upscaleMipBias(1728, 3456, false))(px, py), 2)
  // Under the temporal upscale, drawn at half the display: −1 − 0.3, one level finer.
  assert.equal(lodAt(upscaleMipBias(1728, 3456))(px, py), 2 - 1.296875)
  // The one rule: the read's level (`tileRead`) and the request's (`slotLod`, or the read's own
  // footprint) both come from `atlasLod`, so the tiles asked are the tiles read.
  assert.match(body(TILE_POOL_WGSL, 'slotLod'), /atlasLod\(/)
  assert.match(body(TILE_POOL_WGSL, 'tileRead'), /atlasLod\(/)
  const request = body(wgslSource(TILE_REQUEST_WGSL), 'colorRequestIndex')
  assert.match(request, /Footprint\(slot,s,uv,ddx,ddy,aniso\)/)
  assert.match(request, /lod=slotLod\(s,ddx,ddy\)/)
  // The camera passes read the offset from their uniform.
  assert.match(body(TILE_POOL_WGSL, 'atlasLod'), /\+uni\.mipBias;\}/)
})

// A texture the oversubscribed pool takes levels from adds its own offset, from its page-table
// header, to the level of every read and every request: both go through the one slot header.
test('the residency bias of the texture header raises the level of the read and of the request', () => {
  assert.match(body(TILE_POOL_WGSL, 'slotLod'), /atlasLod\([^)]*\)\+s\.bias,0\.0,/)
  assert.match(body(TILE_POOL_WGSL, 'tileRead'), /atlasLod\(px,py\)\+s\.bias;/)
  const slot = wgslSource(tileKindWgsl('color', TILE_POOL_WGSL))
  assert.match(slot, /f32\(\(first>>8u\)&0xffu\)\/16\.0\);/)
})
