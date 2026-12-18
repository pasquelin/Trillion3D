// Painted layers: weights a sample, each component drawn with its own weights' textures in an
// instance of the terrain's material, mixed, and the layer dominating a quad naming what the
// quad is made of.
import '../../materials/graph/compilerHeld.fixture.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { MaterialInstance } from '../../../../sdk-core/src/world/material/materialInstance.ts'
import { compileGraph } from '../../materials/graph/compile.ts'
import { COLOR_SAMPLE_WGSL } from '../../materials/virtual/wgsl.ts'
import { bareTerrain } from './terrainFrame.fixture.ts'
import {} from './layerBlend.ts'
import { checkedLayers, checkedPhysicalMaterial } from './layers.ts'
import { rowsSince } from '../../../../sdk-core/src/texture/contract.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { grass, options } from './layers.fixture.ts'

test('a physical material’s restitution, rubber and print are each a number from 0 to 1, else refused', () => {
  for (const field of ['restitution', 'rubber', 'print'])
    for (const share of [null, true, '0.7', NaN, -0.1, 1.5])
      assert.throws(
        () => checkedPhysicalMaterial({ name: 'sand', [field]: share } as never),
        { code: 'INVALID_TERRAIN' },
        `${field} ${String(share)}`,
      )
  const sand = { name: 'sand', restitution: 0, rubber: 0.05, print: 1 }
  assert.deepEqual(checkedPhysicalMaterial(sand), sand, 'shares within 0 to 1')
})

test('a layer’s minimumWeight is a number from 0 to 1, else refused: a value any other kind is not read as one', () => {
  for (const minimumWeight of [false, true, '0.5', [], NaN, -0.1, 1.5])
    assert.throws(
      () => checkedLayers([{ name: 'rock', minimumWeight } as never]),
      { code: 'INVALID_TERRAIN' },
      `minimumWeight ${JSON.stringify(minimumWeight)}`,
    )
  assert.equal(checkedLayers([{ name: 'rock', minimumWeight: 0.5 }])[0].minimumWeight, 0.5)
  assert.equal(checkedLayers([{ name: 'rock' }]).length, 1, 'left out, 0')
})

test('weights are written and read back a sample at a time, held to 0 to 1, by layer', () => {
  const { terrain } = bareTerrain(options)
  const region = { x: 3, z: 4, width: 2, depth: 2 }
  terrain.writeWeights(1, region, [0, 0.5, 1, 2])
  assert.deepEqual([...terrain.readWeights(1, region)], [0, Math.fround(128 / 255), 1, 1])
  assert.deepEqual([...terrain.readWeights(0, region)], [0, 0, 0, 0], 'another layer untouched')
  assert.throws(() => terrain.writeWeights(5, region, [0, 0, 0, 0]), { code: 'INVALID_TERRAIN' })
  assert.throws(() => terrain.writeWeights(0, { ...region, x: 32 }, [0, 0, 0, 0]), {
    code: 'INVALID_TERRAIN',
  })
  // A region refused before anything is made for it, however large it says it is.
  for (const [layer, width] of [
    [0, 1e9],
    [9, 1e9],
  ])
    assert.throws(() => terrain.readWeights(layer, { x: 0, z: 0, width, depth: 1e9 }), {
      code: 'INVALID_TERRAIN',
    })
})

test('the layer dominating a quad names what it is made of, past its least weight', () => {
  const { terrain } = bareTerrain({ ...options, physicalMaterial: { name: 'dirt' } })
  terrain.writeWeights(0, { x: 0, z: 0, width: 4, depth: 4 }, new Array(16).fill(0.6))
  terrain.writeWeights(1, { x: 0, z: 0, width: 4, depth: 4 }, new Array(16).fill(0.4))
  assert.deepEqual(terrain.surfaceAt(1.5, 2.5), {
    quad: [1, 2],
    layer: 0,
    name: 'grass',
    physicalMaterial: grass,
  })
  terrain.writeWeights(1, { x: 0, z: 0, width: 4, depth: 4 }, new Array(16).fill(0.45))
  terrain.writeWeights(0, { x: 0, z: 0, width: 4, depth: 4 }, new Array(16).fill(0))
  assert.equal(terrain.surfaceAt(1.5, 2.5)!.layer, -1, 'rock under its least weight of 0.5')
  assert.equal(terrain.surfaceAt(1.5, 2.5)!.physicalMaterial!.name, 'dirt', "the terrain's")
  terrain.setComponentPhysicalMaterial(0, 0, { name: 'gravel' })
  assert.equal(terrain.surfaceAt(1.5, 2.5)!.physicalMaterial!.name, 'gravel', "its component's")
  assert.equal(terrain.surfaceAt(20, 2)!.physicalMaterial!.name, 'dirt', 'another component')
  terrain.writeWeights(1, { x: 0, z: 0, width: 4, depth: 4 }, new Array(16).fill(0.7))
  assert.equal(terrain.surfaceAt(1.5, 2.5)!.name, 'rock')
  assert.equal(terrain.surfaceAt(-1, 2), null)
  assert.equal(terrain.surfaceAt(32, 32)!.quad.join(), '31,31', 'its far edge')
})

test('a hole and an absent component are made of nothing: no surface there', () => {
  const { terrain } = bareTerrain({ ...options, physicalMaterial: { name: 'dirt' } })
  terrain.writeWeights(0, { x: 0, z: 0, width: 4, depth: 4 }, new Array(16).fill(1))
  terrain.writeHoles({ x: 1, z: 2, width: 1, depth: 1 }, [1])
  assert.equal(terrain.surfaceAt(1.5, 2.5), null, 'a hole: a ray or a body passes it')
  assert.equal(terrain.surfaceAt(0.5, 2.5)!.name, 'grass', 'the quad beside it')
  terrain.setComponent(1, 0, false)
  assert.equal(terrain.surfaceAt(20, 2), null, 'an absent component')
  assert.equal(terrain.surfaceAt(16, 2), null, "its first quad, past the shared border's samples")
  assert.equal(terrain.surfaceAt(15.5, 2)!.physicalMaterial!.name, 'dirt', 'component 0 still')
})

test('each component wears an instance holding its weights; a write paints its textures again', () => {
  const { terrain, frame, state } = bareTerrain(options)
  const g = material.graph('surface')
  const colours = [0.1, 0.2, 0.3, 0.4, 0.5].map((c) => g.constant(c, c, c))
  g.output('baseColor', terrain.blendLayers(g, colours))
  terrain.material = material.meshStandard({ graph: g })
  frame([0, 5, 0], 30)
  terrain.writeWeights(4, { x: 15, z: 1, width: 3, depth: 1 }, [1, 0.5, 0.25])
  const [left, right] = [state.held[0]!, state.held[1]!]
  const dress = left.mesh.material as MaterialInstance
  assert.equal(dress.parent, terrain.material)
  assert.equal(left.dress.textures.length, 2, 'two textures: four layers each')
  assert.equal(left.kept[left.level]!.keeper.material, dress, 'its keepers wear it too')
  assert.notEqual(right.mesh.material, dress, 'each component its own')
  // Layer 4 is the red of the second texture; samples 15 and 16 lie in the first component.
  const texel = (held: typeof left, i: number) =>
    (held.dress.textures[1].image as { data: Uint8Array }).data[4 * (1 * 17 + i)]
  assert.deepEqual([texel(left, 15), texel(left, 16)], [255, 128])
  assert.deepEqual([texel(right, 0), texel(right, 1)], [128, 64], 'shared sample 16 is its 0')
  assert.ok(left.dress.textures[1].version > 0, 'told written')
  // The rows it wrote alone are named, a component's own: the upload sends them alone.
  const textures = (rank: number) => state.held[rank]!.dress.textures
  const sent = textures(0).map((texture) => texture.version)
  terrain.writeWeights(4, { x: 2, z: 5, width: 2, depth: 3 }, new Array(6).fill(0.5))
  textures(0).forEach((texture, group) =>
    assert.deepEqual(rowsSince(texture, sent[group], [0, 0]), [5, 7], 'rows 5 to 7, each texture'),
  )
  terrain.writeWeights(4, { x: 16, z: 20, width: 1, depth: 2 }, [1, 1])
  assert.deepEqual(texelRows(textures(3)[1]), [4, 5], "rows 20 and 21 are component 1,1's 4 and 5")
  assert.deepEqual(texelRows(textures(2)[1]), [4, 5], "and component 0,1's: it shares sample 16")
})

test('a component dressed again keeps the weights textures its new material reads, unwritten', () => {
  const { terrain, frame, state } = bareTerrain(options)
  const blended = () => {
    const g = material.graph('surface')
    const colours = [0.1, 0.2, 0.3, 0.4, 0.5].map((c) => g.constant(c, c, c))
    g.output('baseColor', terrain.blendLayers(g, colours))
    return material.meshStandard({ graph: g })
  }
  terrain.material = blended()
  frame([0, 5, 0], 30)
  const held = state.held[0]!
  const [first, second] = held.dress.textures
  const versions = [first!.version, second!.version]
  terrain.material = blended()
  assert.equal(held.dress.textures[0], first, 'the same texture')
  assert.equal(held.dress.textures[1], second)
  assert.deepEqual([first!.version, second!.version], versions, 'none of its texels written again')
  assert.equal((held.mesh.material as MaterialInstance).parent, terrain.material)
  // The instance it wore lets the textures go: as many listeners however often it is dressed.
  const heard = [first!._listeners.size, second!._listeners.size]
  for (let k = 0; k < 4; k++) terrain.material = blended()
  assert.deepEqual([first!._listeners.size, second!._listeners.size], heard, 'no listener left')
})

test('a material whose graph changes, worn again, leaves no listener on the weights textures', () => {
  const { terrain, frame, state } = bareTerrain(options)
  const graph = (c: number) => {
    const g = material.graph('surface')
    const colours = [0.1, 0.2, 0.3, 0.4, c].map((v) => g.constant(v, v, v))
    g.output('baseColor', terrain.blendLayers(g, colours))
    return g
  }
  const worn = material.meshStandard({ graph: graph(0.5) })
  terrain.material = worn
  frame([0, 5, 0], 30)
  const held = state.held[0]!
  const textures = held.dress.textures.filter(Boolean)
  const heard = textures.map((t) => t._listeners.size)
  for (let k = 0; k < 4; k++) {
    // Read before it is worn again: its instance made anew over the new graph.
    void (held.mesh.material as MaterialInstance).graph
    worn.graph = graph(0.6 + k / 10)
    void (held.mesh.material as MaterialInstance).graph
    terrain.material = worn
  }
  assert.deepEqual(
    textures.map((t) => t._listeners.size),
    heard,
    'as many listeners however often its graph changes',
  )
})

/** The rows the last write of `texture` moved. */
const texelRows = (texture: Texture) => rowsSince(texture, texture.version - 1, [0, 0])

test('the blend reads one texture a four layers and compiles as a surface', () => {
  const { terrain } = bareTerrain(options)
  const g = material.graph('surface')
  const colours = [0.1, 0.2, 0.3, 0.4, 0.5].map((c) => g.constant(c, c, c))
  g.output('baseColor', terrain.blendLayers(g, colours, [undefined, g.constant(0.8)]))
  const compiled = compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
  assert.equal(compiled.reads, 2)
})
