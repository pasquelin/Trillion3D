// The covered copy of a page's material (`groundCover.ts`, `followCover`): nothing covered with no
// blades, the copy followed in place — a colour, a number, a texture, a graph value —, a graph worn
// after the blades grow covered, a height layer changed dressing the terrain again.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { variety } from './blades/seed.fixture.ts'
import { coverGraph, coverParameter, coverValues, holdGroundCover } from './groundCover.ts'
import { FOCAL, evaluate, pageGraph, standIn, covered } from './groundCover.fixture.ts'

test('with no blades nothing is covered: the page’s material is worn, its graph untouched', () => {
  const page = pageGraph()
  const g = coverGraph(page, [])!
  const at = {
    weights: [0.3, 0.7, 0, 0],
    eye: [0, 1.7, 0],
    world: [3, 0, 4],
    normal: [0, 1, 0],
    focal: FOCAL,
  }
  const plain = evaluate(page, page.outputs.baseColor!, at)
  assert.deepEqual(evaluate(g, g.outputs.baseColor!, at), plain)
  // A slot whose values are not written yet covers nothing.
  const unwritten = coverGraph(page, [1])!
  assert.deepEqual(evaluate(unwritten, unwritten.outputs.baseColor!, at), plain)
  assert.equal(coverGraph(new MaterialGraph('surface'), [1]), undefined, 'no base colour, no cover')

  const material = new Material('meshStandard')
  material.graph = page
  const { state, entry } = covered(material)
  const { world, steps, image } = standIn()
  assert.equal(state.worn, material)
  holdGroundCover(world, state, undefined, [])()
  assert.equal(state.worn, material, 'no variety of blades: the page’s material itself')
  assert.equal(state.cover, null)
  const release = holdGroundCover(world, state, undefined, [entry])
  image(state)
  assert.notEqual(state.worn, material)
  assert.ok(state.worn.graph!.nodes.length > page.nodes.length, 'the copy covers')
  assert.equal(page.nodes.length, pageGraph().nodes.length, 'the page’s graph untouched')
  assert.deepEqual(state.worn.graph!.values.get(coverParameter(0, 'rings')), [
    ...coverValues(entry.variety, 1).rings,
  ])
  release()
  image(state)
  assert.equal(state.worn, material, 'the blades gone: the page’s material again')
  assert.equal(state.cover, null)
  assert.equal(steps.length, 0, 'no image followed')
})

test('the copy follows the page in place: a colour, a number, a texture told, a graph value', () => {
  const texture = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  const g = pageGraph()
  g.output('roughness', g.scalarParameter('rough', 0.9))
  const material = new Material('meshStandard', { map: texture })
  material.graph = g
  const { state, entry } = covered(material)
  const { world, image, asked } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  const copy = state.worn
  const told = asked()
  material.color.setRGB(0.25, 0.5, 0.75)
  assert.ok(asked() > told, 'a change of the page draws the world again')
  material.metalness = 0.5
  texture.needsUpdate = true
  g.set('rough', 0.4)
  image(state)
  assert.equal(state.worn, copy, 'no copy made again, no program compiled again')
  assert.deepEqual(copy.color.toArray(), [0.25, 0.5, 0.75])
  assert.equal(copy.metalness, 0.5)
  assert.equal(copy.map, texture, 'the texture shared, told by itself')
  assert.equal(copy.graph!.values.get('rough'), 0.4)
  // Another texture, another program: the copy made again.
  material.map = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  image(state)
  image(state)
  assert.notEqual(state.worn, copy)
  assert.equal(state.worn.map, material.map)
})

test('a graph the page wears after its blades grow is covered', () => {
  // Tinted by its vertices, which no graph of its fields reads: not covered.
  const material = new Material('meshStandard', { vertexColors: true })
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  assert.equal(state.worn, material, 'no graph, none of its fields: nothing to cover')
  assert.equal(entry.covered, false, 'and no fine grass to lay')
  material.graph = pageGraph()
  image(state)
  image(state)
  assert.notEqual(state.worn, material, 'its graph covered')
  assert.ok(state.worn.graph!.nodes.length > material.graph.nodes.length)
})

test('a variety given another height layer dresses the terrain again, its graph reading it', () => {
  const material = new Material('meshStandard')
  material.graph = pageGraph()
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  const copy = state.worn
  entry.variety = variety({ density: 900 })
  image(state)
  image(state)
  assert.equal(state.worn, copy, 'another density: written in place')
  entry.variety = variety({ density: 900 }, { heightLayer: 'rock' })
  image(state)
  image(state)
  assert.notEqual(state.worn, copy, 'another height layer: another graph')
  const made = state.worn
  entry.variety = variety({ density: 2500 }, { heightLayer: 'rock' })
  image(state)
  image(state)
  assert.equal(state.worn, made, 'the same height layer: in place')
})
