// The program of a post-process material: the scene texture nodes, the refusals, the layout of the uniforms.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { compileGraph } from '../../materials/graph/compile.ts'
import { SHADOW_COLOR_SAMPLE_WGSL } from '../../materials/virtual/wgsl.ts'
import { isRefusal } from '../../materials/graph/kept.ts'
import { WORLD_TIME, timeReadOf } from '../../materials/graph/clocks.ts'
import { Blendables } from '../../../../sdk-core/src/world/effect/blendables.ts'
import { blendablesAnimated } from '../../frame/render/encodeBlendables.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { POST_GIVEN } from './postLayout.ts'
import { postProgramOf } from './postProgram.ts'
import { SCENE_TEXTURE_NUMBERS } from '../../materials/graph/sceneTextures.ts'

test('a material with no graph is the one plain program', () => {
  const a = postProgramOf(material.postProcess())
  const b = postProgramOf(material.postProcess({ emissive: 0xff0000 }))
  assert.ok(a && b && !isRefusal(a) && !isRefusal(b))
  assert.equal(a, b)
  assert.equal(a.bytes, POST_GIVEN.words * 4)
  assert.ok(!a.wgsl.includes('MgValues'))
})

test('a scene texture node reads the image by its number, and the custom stencil as a value', () => {
  const g = material.graph('postProcess')
  const colour = g.sceneTexture('postProcessInput0', undefined, true)
  const stencil = g.channel(g.sceneTexture('customStencil'), 'r')
  g.output('emissive', g.multiply(g.channel(colour, 'rgb'), stencil))
  const program = postProgramOf(material.postProcess({ graph: g }))
  assert.ok(program && !isRefusal(program))
  assert.match(
    program.wgsl,
    new RegExp(`ppScene\\(${SCENE_TEXTURE_NUMBERS.postProcessInput0}u,ctx\\.uvs\\[0\\],true\\)`),
  )
  assert.match(program.wgsl, new RegExp(`ppScene\\(${SCENE_TEXTURE_NUMBERS.customStencil}u,`))
  assert.equal(timeReadOf(program.graph!.uses), 0, 'it reads no clock')
  assert.equal(program.bytes, POST_GIVEN.words * 4 + program.graph!.slots.bytes)
})

test('a graph that reads the time is animated', () => {
  const g = material.graph('postProcess')
  g.output('emissive', g.multiply(g.constant(1, 1, 1), g.sine(g.time(), 1)))
  const program = postProgramOf(material.postProcess({ graph: g }))
  assert.ok(program && !isRefusal(program))
  assert.equal(timeReadOf(program.graph?.uses), WORLD_TIME)
  // The blendables read every clock their graphs read, a plain one none.
  const chain = new Blendables()
  const rt = { context: { effects: { blendables: chain } } } as unknown as WebgpuPagesRuntime
  chain.add(material.postProcess())
  assert.equal(blendablesAnimated(rt), 0, 'a plain material reads no clock')
  chain.add(material.postProcess({ graph: g }))
  assert.equal(blendablesAnimated(rt), WORLD_TIME)
})

test('a texture read, a world position and a scene texture of another domain are refused', () => {
  const textured = material.graph('postProcess')
  textured.output('emissive', textured.channel(textured.textureSample(new Texture()), 'rgb'))
  const refused = postProgramOf(material.postProcess({ graph: textured }))
  assert.ok(isRefusal(refused))
  assert.match(refused.error, /does not read a texture/)

  const placed = material.graph('postProcess')
  placed.output('emissive', placed.worldPosition())
  const world = postProgramOf(material.postProcess({ graph: placed }))
  assert.ok(isRefusal(world))
  assert.match(world.error, /worldPosition has no value in the postProcess domain/)

  const surface = material.graph('surface')
  surface.output('emissive', surface.channel(surface.sceneTexture('sceneColor'), 'rgb'))
  assert.throws(
    () => compileGraph(surface, { sample: SHADOW_COLOR_SAMPLE_WGSL, derivatives: 'screen' }),
    /sceneTexture has no value in the surface domain/,
  )
})

test('the graph of a post-process material wires the colour and the opacity alone', () => {
  const g = material.graph('postProcess')
  assert.throws(
    () => g.output('baseColor', g.constant(1, 1, 1)),
    /postProcess domain does not read/,
  )
  assert.doesNotThrow(() => g.output('opacity', g.constant(1)))
})

test('a graph of another domain is refused by a post-process material', () => {
  assert.throws(() => material.postProcess({ graph: material.graph('surface') }), /cannot be worn/)
})

test('a material reads the image under the pixel of the image it writes, of its own size where it has one', () => {
  const { wgsl } = postProgramOf(material.postProcess()) as { wgsl: string }
  assert.match(
    wgsl,
    /let uv=at\.xy\/select\(view\.image\.xy,view\.custom\.zw,view\.custom\.z>0\.0\);/,
  )
  assert.match(
    wgsl,
    /let before=textureLoad\(ppInput,vec2i\(ppUv\(uv,view\.image\)\*view\.image\.zw\),0\);/,
  )
})
