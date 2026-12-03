// The cost of a material graph (`costOfGraph`): the operations and texture reads of each stage, as
// the compiled functions write them, and the samplers and textures against their most.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { MAX_TILE_SLOTS } from '../virtual/ids.ts'
import { costOfGraph } from './graphCode.ts'
import { operationsOf } from './wgslCount.ts'

test('a cost counts the operations and the texture reads of each stage, and the outputs it evaluates', () => {
  const g = material.graph('surface')
  // uv × 2 here and at the two pixels beside, their two differences, the read: 6, a read.
  const read = g.textureSample(new Texture(), { uv: g.texCoord(0, 2, 2) })
  g.output('baseColor', g.channel(read, 'rgb'))
  // time × π, sin, max, min: 4.
  g.output('metallic', g.clamp(g.sine(g.time(), 2), -1, 1))
  // normal × 0.1: 1, at each vertex.
  g.output('worldPositionOffset', g.multiply(g.vertexNormal(), 0.1))
  // An opaque surface reads no opacity: it is not compiled, so it costs nothing.
  g.output('opacity', g.sine(g.time(), 2))
  assert.deepEqual(costOfGraph(g, {}), {
    vertex: { instructions: 1, textureReads: 0, outputs: ['worldPositionOffset'] },
    pixel: { instructions: 10, textureReads: 1, outputs: ['baseColor', 'metallic'] },
    samplers: { used: 1, max: 16 },
    textures: { used: 1, max: MAX_TILE_SLOTS },
  })
  assert.deepEqual(costOfGraph(g, { blend: 'blend' }).pixel.outputs, [
    'baseColor',
    'metallic',
    'opacity',
  ])
})

test('each read of a texture is counted where a function makes it, each texture once', () => {
  const g = material.graph('surface')
  const texture = new Texture()
  const read = g.channel(g.textureSample(texture), 'rgb')
  g.output('baseColor', read)
  g.output('emissive', read)
  g.output('roughness', g.channel(g.textureSample(texture, { mipMode: 'level', mip: 2 }), 'r'))
  const cost = costOfGraph(g, {})
  assert.equal(cost.pixel.textureReads, 3, 'the base colour, the emission, and the level read')
  assert.deepEqual(cost.textures, { used: 1, max: MAX_TILE_SLOTS })
  assert.deepEqual(cost.samplers, { used: 1, max: 16 })
  const plain = material.graph('surface')
  plain.output('baseColor', plain.constant(1, 0, 0))
  assert.deepEqual(costOfGraph(plain, {}).samplers, { used: 0, max: 16 })
})

test("a sparse volume's reads are texture reads, its volume no texture of the atlas", () => {
  const g = material.graph('volume')
  g.output('emissive', g.channel(g.sparseVolumeTextureSample(0), 'rgb'))
  const cost = costOfGraph(g, {})
  assert.equal(cost.pixel.textureReads, 2, 'the levels below and above')
  assert.deepEqual(cost.textures, { used: 0, max: MAX_TILE_SLOTS })
  assert.deepEqual(cost.samplers, { used: 0, max: 16 })
})

test('a graph that does not compile has no cost: it is refused, naming its node', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.add(g.constant(1, 2, 3), g.constant(1, 2)))
  assert.throws(
    () => costOfGraph(g, {}),
    (error) => error instanceof EngineError && error.details.node === 2,
  )
})

test('an operation is an operator, a conversion or a call; a constructor, a literal and its sign are none', () => {
  const count = (body: string) => operationsOf(body).operations
  assert.equal(count('let v0:f32=(1.0 - -2.0);'), 1, 'a minus, then the sign of a literal')
  assert.equal(count('let v0:f32=f(-a,(-1.0));'), 2, 'the call and the negation of a word')
  assert.equal(count('let v0:vec3f=vec3f(1.0,-2.0,3.0);'), 0)
  assert.equal(count('let v0:MgBlend=MgBlend(a,b);'), 0, 'a structure built')
  assert.equal(count('let v0:array<vec3<f32>,2>=array<vec3<f32>,2>(a,b);'), 0)
  assert.equal(count('let v0:u32=bitcast<u32>(x)+u32(y);'), 3, 'a cast, a plus, a conversion')
  assert.equal(count('for(var i=0;i<4;i++){x+=1.0;}'), 3, 'the test, the step, the sum')
  assert.equal(count('if(a&&!b){return select(c,d,e<=f);}'), 4)
  assert.deepEqual(operationsOf('return mix(a,vec3f(b),dot(c,d));').calls, ['mix', 'dot'])
})
