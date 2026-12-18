// The nearest translucent layer's suns' shares packed where its fragments read them (`frontShadowPack.ts`, #1679): the last band of
// the front's traced radiance, a texel a pixel — the first sun's share, the second's, the front pass's depth, the third's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { functionBody } from '../../../../materials/texture/shaderRule.fixture.ts'
import { frontShadowPackWgsl } from './frontShadowPack.ts'

test("the pack writes the layer's first three suns and the front pass's depth into the last band, zero where no flag", () => {
  const pack = functionBody(frontShadowPackWgsl(), 'frontShadowPack')
  assert.match(pack, /let row=textureDimensions\(traced\)\.y-size\.y;/)
  assert.match(pack, /k<min\(textureNumLayers\(frontMask\),3u\)/)
  assert.match(
    pack,
    /let depth=select\(0u,bitcast<u32>\(textureLoad\(frontDepth,coord,0\)\),covered\);/,
  )
  assert.match(
    pack,
    /textureStore\(traced,vec2u\(id\.x,id\.y\+row\),vec4u\(bitcast<u32>\(share\.x\),bitcast<u32>\(share\.y\),depth,bitcast<u32>\(share\.z\)\)\);/,
  )
})
