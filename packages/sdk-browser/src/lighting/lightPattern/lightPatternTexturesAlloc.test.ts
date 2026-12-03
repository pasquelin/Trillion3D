// The textures a light pattern's graph reads, asked at each image — by the atlas's slots, the
// warming of their maps, the masks drawn apart from the atlas and the sun's function for the fog —,
// allocate nothing (`lightPatternTextures`): they are read into a list the material holds
// (`slots.current`'s `into`), where each ask made a new one. Measured as the optimiser compiles
// it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an
// object made an ask weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { lightPatternTextures } from './graphSlot.ts'

test('the textures a light pattern’s graph reads are asked at each image allocating nothing', () => {
  const g = material.graph('lightPattern')
  const map = new Texture()
  g.output('emissive', g.channel(g.textureSample(map), 'rgb'))
  const worn = material.lightPattern({ graph: g })
  const textures = lightPatternTextures(worn)
  assert.deepEqual([...textures], [map], 'the texture its graph reads')
  assert.equal(lightPatternTextures(worn), textures, 'the material’s one list, refilled')
  let other = 0
  const bytes = grown(() => {
    if (lightPatternTextures(worn)[0] !== map) other++
  })
  assert.equal(other, 0, 'its texture at every ask')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} asks`)
})
