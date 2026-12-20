// The projection onto the thin water: the suns' pass over the input `water` (`projectionWgsl.ts`,
// `../../../../lighting/shadows/pagedShadow/inputType.ts`), an indirect dispatch over the list of the tiles that hold water into a layer of the mask a
// sun (`waterSunProjection.ts`). A pixel is the water's surface where its shading wrote a normal, at the water's
// depth; it reads no surface flags and is shaded like an opaque receiver (normal bias, back faces culled).
import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowSunsProjectionWgsl } from './projectionWgsl.ts'
import { functionBody } from '../../../../materials/texture/shaderRule.fixture.ts'

const layout = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 63, sunMapCapacity: 18 })
const water = pagedShadowSunsProjectionWgsl(layout, 'water')

test('a pixel is a tile’s of the list of the tiles that hold water, valid where a normal was written', () => {
  const pixel = functionBody(water, 'pagedShadowPixelOf')
  assert.ok(pixel.includes('let listed=rank<pagedShadowWaterCount.x;'))
  assert.ok(pixel.includes('let deviceZ=textureLoad(pagedShadowSceneDepth,coord,0);'))
  assert.ok(pixel.includes('p.info.valid=p.inRect&&deviceZ>0.0&&dot(normal,normal)>0.25;'))
  assert.ok(pixel.includes('p.info.worldNormal=normalize(normal);'))
  assert.ok(water.includes('pagedShadowPixelOf(flatIndex(groupId,groups,1u),groupIndex)'))
  assert.ok(water.includes('var<uniform> pagedShadowWaterCount:vec4u;'), 'the count a uniform')
})

test('the water’s program reads no surface flags, thin transmission or coat, moves the receiver like an opaque surface and writes a sun’s layer of the suns’ mask', () => {
  // the water reads no surface flags, thin transmission or coat
  {
    for (const name of [
      'pagedShadowFlags',
      'pagedShadowSurfaceOf',
      'pagedShadowLobes',
      'subsurfaceColor',
    ])
      assert.ok(!water.includes(name), `${name} stays out of the water's program`)
  }
  // the receiver is moved along its normal like an opaque surface, and back faces are culled
  {
    assert.ok(water.includes('let receiver=pagedShadowReceiverOf(pixel,pixel.info.valid);'))
    assert.ok(water.includes('pagedShadowFacesAwayFromSun'), 'the region test of the surfaces')
  }
  // the program writes a layer of the suns’ mask a sun
  {
    assert.ok(water.includes('textureStore(pagedShadowSunMask,pixel.pos,k,'))
  }
})
