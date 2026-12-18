// What the covered copy listens to (`groundCover.ts`, `followCover`): nothing left on the page once its
// blades or its terrain go, a material disposed then worn again heard as ever, a texture the page no
// longer holds explaining no change.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { material as materials } from '../../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { releaseTerrain } from '../terrain.ts'
import { holdGroundCover } from './groundCover.ts'
import { pageGraph, standIn, covered } from './groundCover.fixture.ts'

test('blades that come and go, and a terrain that leaves, leave no listener on the page', () => {
  const field = new Texture({ data: new Uint8Array(4), width: 1, height: 1 }),
    read = new Texture({ data: new Uint8Array(4), width: 1, height: 1 }),
    called = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  const g = pageGraph()
  // A function of the page's that samples a texture: the copy's own copy of it hears it.
  const fn = materials.function('Speckle')
  fn.output('colour', fn.channel(fn.textureSample(called, { uv: fn.texCoord(0) }), 'rgb'))
  g.output(
    'emissive',
    g.add(g.channel(g.textureSample(read, { uv: g.texCoord(0) }), 'rgb'), g.call(fn).colour!),
  )
  const material = new Material('meshStandard', { map: field })
  material.graph = g
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  const before = [field, read, called, material, fn].map((held) => held._listeners.size)
  for (let cycle = 0; cycle < 5; cycle++) {
    const release = holdGroundCover(world, state, undefined, [entry])
    image(state)
    assert.notEqual(state.worn, material)
    release()
    image(state)
  }
  assert.deepEqual(
    [field, read, called, material, fn].map((held) => held._listeners.size),
    before,
    'as many listeners as before',
  )
  // Gone with its terrain before an image dresses it again: nothing made, nothing held.
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  const release = holdGroundCover(world, state, undefined, [{ ...entry }])
  release()
  releaseTerrain(state)
  assert.equal(state.cover, null)
  assert.equal(state.coverMoved, false, 'no dressing left for a terrain gone')
  assert.equal(state.worn, material)
  assert.deepEqual(
    [field, read, called, material, fn].map((held) => held._listeners.size),
    before,
  )
})

test('a page’s material disposed then worn again is heard as ever', () => {
  const page = new Material('meshStandard')
  page.dispose()
  let told = 0
  page._listeners.subscribe(() => void told++)
  page.color.setRGB(0.1, 0.2, 0.3)
  assert.ok(told > 0, 'its colour written in place repaints its wearers')
})

test('a texture the page no longer holds explains no change: the next is followed', () => {
  const video = new Texture({ data: new Uint8Array(4), width: 1, height: 1 }),
    other = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  // (a) a video its graph read, replaced by another texture.
  const g = pageGraph()
  g.output(
    'emissive',
    g.channel(
      g.textureSample(undefined, { texture: g.textureParameter('tex', other), uv: g.texCoord(0) }),
      'rgb',
    ),
  )
  // The video a value of the graph, over the parameter's own texture: let go once replaced.
  g.set('tex', video)
  const read = new Material('meshStandard')
  read.graph = g
  const a = covered(read)
  const first = standIn()
  holdGroundCover(first.world, a.state, undefined, [a.entry])
  first.image(a.state)
  g.set('tex', other)
  first.image(a.state)
  for (let k = 0; k < 3; k++) {
    video.needsUpdate = true
    if (k === 2) read.roughness = 0.25
    first.image(a.state)
  }
  assert.equal(a.state.worn.roughness, 0.25, 'the page’s roughness followed')
  // (b) a video in a field taken away.
  const before = video._listeners.size
  const field = new Material('meshStandard', { map: video })
  field.graph = pageGraph()
  const b = covered(field)
  const second = standIn()
  holdGroundCover(second.world, b.state, undefined, [b.entry])
  second.image(b.state)
  field.map = null
  video.needsUpdate = true
  second.image(b.state)
  second.image(b.state)
  assert.equal(b.state.worn.map, null, 'the copy holds the map no more')
  assert.equal(video._listeners.size, before, 'and nothing of the cover hears the video')
  for (let k = 0; k < 3; k++) {
    video.needsUpdate = true
    if (k === 2) field.metalness = 0.75
    second.image(b.state)
  }
  assert.equal(b.state.worn.metalness, 0.75, 'and follows the page after')
})
