// A plain material covered (`groundCover.ts`): as the graph of its fields, the same where no grass
// grows; its maps read at their own coordinate sets, a field that holds nothing holding nothing in
// its copy.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { GraphOutput } from '../../../../../sdk-core/src/world/material/graph/outputs.ts'
import { materialParameters } from '../../../../../sdk-core/src/world/material/material.ts'
import { material as materials } from '../../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { holdGroundCover } from './groundCover.ts'
import { FOCAL, evaluate, standIn, covered } from './groundCover.fixture.ts'

test('a plain material is covered as the graph of its fields, the same where no grass grows', () => {
  const material = materials.meshStandard({
    color: '#6b5a45',
    roughness: 0.95,
    metalness: 0.1,
    emissive: '#102030',
    emissiveIntensity: 2,
  })
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  const release = holdGroundCover(world, state, undefined, [entry])
  image(state)
  const copy = state.worn
  assert.notEqual(copy, material, 'covered')
  assert.equal(material.graph, undefined, 'the page left plain')
  assert.equal(entry.covered, true, 'its fine grass there to lay')
  const g = copy.graph!
  const at = (w: number) => ({
    weights: [0, w, 0, 0],
    eye: [0, 1.7, 0],
    world: [3, 0, 4],
    normal: [0, 1, 0],
    focal: FOCAL,
  })
  const read = (name: GraphOutput, w = 0) => evaluate(g, g.outputs[name]!, at(w))
  // Where no grass grows, its fields, exactly.
  const { color: c, emissive: e } = material
  assert.deepEqual(read('baseColor'), [c.r, c.g, c.b])
  assert.deepEqual(read('roughness'), [0.95])
  assert.deepEqual(read('metallic'), [0.1])
  assert.deepEqual(read('emissive'), [2 * e.r, 2 * e.g, 2 * e.b])
  // Where it grows, covered as a page with a graph is.
  assert.notDeepEqual(read('baseColor', 1), [c.r, c.g, c.b])
  // Its fields followed in place.
  material.color.setRGB(0.3, 0.2, 0.1)
  material.roughness = 0.6
  image(state)
  image(state)
  assert.equal(state.worn, copy, 'no copy made again')
  assert.deepEqual(read('baseColor'), [0.3, 0.2, 0.1])
  assert.deepEqual(read('roughness'), [0.6])
  release()
  image(state)
  assert.equal(state.worn, material)
  assert.equal(entry.covered, false)
})

test('a plain material’s map is read at its own coordinate set; a field no graph of its fields reads leaves it bare', () => {
  const map = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  map.channel = 1
  const material = materials.meshStandard({ map })
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  const g = state.worn.graph!
  const sample = g.nodes.find((n) => n.kind === 'textureSample' && g.textures.get(n.id) === map)
  assert.ok(sample, 'its map sampled')
  assert.equal((sample.props as { constCoordinate: number }).constCoordinate, 1)
  for (const fields of [
    { normalMap: map },
    { aoMap: map },
    { vertexColors: true },
    { transparent: true, opacity: 0.5 },
    { alphaTest: 0.5 },
    { ior: 1.8 },
    { specularIntensity: 0.5 },
  ]) {
    const bare = materials.meshPhysical(fields)
    const held = covered(bare)
    holdGroundCover(world, held.state, undefined, [held.entry])
    image(held.state)
    assert.equal(held.state.worn, bare, `${Object.keys(fields)} left bare`)
    assert.equal(held.entry.covered, false)
  }
  const lambert = materials.meshLambert({})
  const held = covered(lambert)
  holdGroundCover(world, held.state, undefined, [held.entry])
  image(held.state)
  assert.equal(held.state.worn, lambert, 'another surface model, left bare')
})

test('a plain material’s field that holds nothing holds nothing in its copy, followed in place', () => {
  const map = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  const material = materials.meshStandard({ map, emissiveMap: null })
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  // Its map taken away: the copy made again, without it.
  material.map = null
  image(state)
  image(state)
  const copy = state.worn
  assert.notEqual(copy, material, 'covered')
  for (const [key, value] of materialParameters(copy))
    if (key !== 'graph') assert.notEqual(value, copy.graph, `${key} holds no graph`)
  assert.equal(copy.map, material.map)
  assert.equal(copy.emissiveMap, material.emissiveMap)
  // A change after it is written in place: no copy made again, no program compiled again.
  material.roughness = 0.5
  image(state)
  image(state)
  assert.equal(state.worn, copy, 'no copy made again')
  assert.equal(copy.roughness, 0.5)
})

test('a plain material’s map read at another coordinate set is read there by its copy', () => {
  const map = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  const material = materials.meshStandard({ map })
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  const coordinate = () => {
    const g = state.worn.graph!
    const sample = g.nodes.find((n) => n.kind === 'textureSample' && g.textures.get(n.id) === map)
    return (sample?.props as { constCoordinate: number } | undefined)?.constCoordinate
  }
  assert.equal(coordinate(), 0)
  const copy = state.worn
  map.channel = 1
  image(state)
  image(state)
  assert.notEqual(state.worn, copy, 'the copy made again')
  assert.equal(coordinate(), 1, 'its map read at its new set')
  // Told again at the same set: nothing made again.
  const now = state.worn
  map.needsUpdate = true
  image(state)
  image(state)
  assert.equal(state.worn, now)
})
