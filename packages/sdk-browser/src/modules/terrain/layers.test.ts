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
import { blendLayers } from './layerBlend.ts'
import { checkedLayers, checkedPhysicalMaterial, type TerrainLayer } from './layers.ts'
import { rowsSince } from '../../../../sdk-core/src/texture/contract.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'

const grass = { name: 'grass', friction: 0.9 },
  rock = { name: 'rock', friction: 0.6, restitution: 0.1 }
const layers: TerrainLayer[] = [
  { name: 'grass', physicalMaterial: grass },
  { name: 'rock', physicalMaterial: rock, minimumWeight: 0.5, blend: 'height' as const },
  { name: 'sand' },
  { name: 'snow', blend: 'alpha' as const },
  { name: 'mud' },
]
const options = { components: [2, 2] as [number, number], grain: 16 as const, layers }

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

/** A graph that computes: each wire a number, a texture read the four weights `painted` gives its
 *  parameter — what the surface would compute at one pixel. */
function numberGraph(painted: Record<string, number[]>) {
  return {
    texCoord: () => 0,
    textureParameter: (name: string) => name,
    textureSample: (_: unknown, { texture }: { texture: string }) => painted[texture],
    channel: (pin: number[], mask: string) => pin['rgba'.indexOf(mask)],
    constant: (c: number) => c,
    add: (a: number, b: number) => a + b,
    multiply: (a: number, b: number) => a * b,
    divide: (a: number, b: number) => a / b,
    lerp: (a: number, b: number, t: number) => a + (b - a) * t,
    clamp: (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x)),
  } as unknown as Parameters<typeof blendLayers>[0]
}

test('the blend mixes: by weight, by height renormalised, alpha laid over', () => {
  const inputs = [10, 20, 30, 40, 50] as unknown as Parameters<typeof blendLayers>[2]
  const g = numberGraph({ terrainWeights0: [0.5, 0.3, 0.2, 0], terrainWeights1: [0, 0, 0, 0] })
  const weightOnly: TerrainLayer[] = layers.map((layer) => ({ ...layer, blend: 'weight' }))
  assert.ok(Math.abs((blendLayers(g, weightOnly, inputs) as unknown as number) - 17) < 1e-9)
  // Rock height-blended at height 0.9: clamp(lerp(-1, 1, 0.3) + 0.9) = 0.5; the sum 1.2.
  const heights = [undefined, 0.9] as unknown as Parameters<typeof blendLayers>[3]
  const mixed = blendLayers(g, layers.slice(0, 3), inputs, heights) as unknown as number
  assert.ok(Math.abs(mixed - (10 * 0.5 + 20 * 0.5 + 30 * 0.2) / 1.2) < 1e-9, `${mixed}`)
  // Snow alpha-blended at 0.75 lies over the rest by its weight; the fifth layer, mud, read second.
  const snowy = numberGraph({ terrainWeights0: [1, 0, 0, 0.75], terrainWeights1: [0.25, 0, 0, 0] })
  const over = blendLayers(snowy, weightOnly.slice(0, 3).concat(layers.slice(3)), inputs)
  assert.ok(Math.abs((over as unknown as number) - ((10 + 50 * 0.25) * 0.25 + 40 * 0.75)) < 1e-9)
})

test('a mask layer takes none of a drawn layer’s fields, refused by name; its mask true or false', () => {
  const mown = { name: 'mown', mask: true }
  assert.deepEqual(checkedLayers([mown]), [mown])
  for (const [field, value] of [
    ['blend', 'weight'],
    ['physicalMaterial', { name: 'turf' }],
    ['minimumWeight', 0],
  ] as const)
    assert.throws(
      () => checkedLayers([{ ...mown, [field]: value }]),
      (error: { code?: string; details?: object }) =>
        error.code === 'INVALID_TERRAIN' && Object.keys(error.details ?? {}).includes(field),
      field,
    )
  for (const mask of ['yes', 1, null])
    assert.throws(() => checkedLayers([{ name: 'mown', mask } as never]), {
      code: 'INVALID_TERRAIN',
    })
  assert.equal(checkedLayers([{ name: 'rock', mask: false, blend: 'height' }]).length, 1)
})

test('a mask dominates no quad: painted whole, the surface is a drawn layer’s or the terrain’s', () => {
  const { terrain } = bareTerrain({
    ...options,
    layers: [layers[0]!, { name: 'mown', mask: true }],
    physicalMaterial: { name: 'dirt' },
  })
  const region = { x: 0, z: 0, width: 4, depth: 4 }
  terrain.writeWeights(1, region, new Array(16).fill(1))
  terrain.writeWeights(0, region, new Array(16).fill(0.3))
  assert.equal(terrain.surfaceAt(1.5, 2.5)!.name, 'grass', 'the drawn layer, under the mask')
  terrain.writeWeights(0, region, new Array(16).fill(0))
  assert.deepEqual(
    [terrain.surfaceAt(1.5, 2.5)!.layer, terrain.surfaceAt(1.5, 2.5)!.physicalMaterial!.name],
    [-1, 'dirt'],
  )
  assert.deepEqual([...terrain.readWeights(1, { ...region, width: 1, depth: 1 })], [1], 'painted')
})

test('the blend leaves a mask out: no input, no weight in the mix, the graph of its drawn layers', () => {
  const two: TerrainLayer[] = [layers[0]!, layers[1]!]
  const masked = [...two, { name: 'mown', mask: true }]
  // The graph a terrain of masks compiles is the one of its drawn layers alone, to its last byte.
  const compiled = (list: TerrainLayer[], inputs: (number | undefined)[]) => {
    const g = material.graph('surface')
    const wires = inputs.map((c) => (c === undefined ? undefined : g.constant(c, c, c)))
    g.output('baseColor', blendLayers(g, list, wires, [undefined, g.constant(0.8)]))
    return compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
  }
  const plain = compiled(two, [0.1, 0.2])
  for (const [list, inputs] of [
    [masked, [0.1, 0.2]],
    [masked, [0.1, 0.2, 0.9]],
    [
      [two[0]!, masked[2]!, two[1]!],
      [0.1, undefined, 0.2],
    ],
  ] as const) {
    const withMask = compiled([...list], [...inputs])
    assert.equal(withMask.reads, plain.reads, 'its four read once')
    if (list[2]!.mask)
      assert.deepEqual(
        [withMask.wgsl.text, withMask.hash],
        [plain.wgsl.text, plain.hash],
        'a mask past them: the same code',
      )
  }
  // Four drawn layers and a mask: the mask's four is never read.
  const five = [...layers.slice(0, 4), { name: 'mown', mask: true }]
  assert.equal(compiled(five, [0.1, 0.2, 0.3, 0.4]).reads, 1)
  // By numbers: a mask painted whole weighs nothing, even beside a height layer's renormalising.
  const g = numberGraph({ terrainWeights0: [0.5, 1, 0.3, 0], terrainWeights1: [0, 0, 0, 0] })
  const mixed = blendLayers(
    g,
    [layers[0]!, { name: 'mown', mask: true }, { name: 'rock', blend: 'height' }],
    [10, undefined, 30] as unknown as Parameters<typeof blendLayers>[2],
    [undefined, undefined, 0.9] as unknown as Parameters<typeof blendLayers>[3],
  ) as unknown as number
  assert.ok(Math.abs(mixed - (10 * 0.5 + 30 * 0.5) / 1) < 1e-9, `${mixed}`)
  // A drawn layer without its input is refused by name.
  assert.throws(
    () => blendLayers(material.graph('surface'), masked, [undefined, g.constant(1)]),
    (error: { code?: string; details?: { layer?: string } }) =>
      error.code === 'INVALID_TERRAIN' && error.details?.layer === 'grass',
  )
})

test('four masks then a layer drawn: the drawn one reads its weights, the masks’ four no texture', () => {
  const masks = [0, 1, 2, 3].map((k) => ({ name: `mown${k}`, mask: true }))
  const { terrain, frame, state } = bareTerrain({
    ...options,
    layers: [...masks, { name: 'grass' }],
  })
  const g = material.graph('surface')
  g.output('baseColor', terrain.blendLayers(g, [, , , , g.constant(0.5, 0.5, 0.5)]))
  terrain.material = material.meshStandard({ graph: g })
  frame([0, 5, 0], 30)
  const held = state.held[0]!
  assert.equal((held.mesh.material as MaterialInstance).parent, terrain.material, 'dressed')
  const { textures } = held.dress
  assert.deepEqual(
    [0, 1].map((group) => group in textures),
    [false, true],
    'one texture, the drawn layer’s four; none for four masks the graph never reads',
  )
  // A write of the drawn layer reaches its texture; one of a mask, none to send.
  terrain.writeWeights(4, { x: 1, z: 2, width: 1, depth: 1 }, [1])
  assert.equal((textures[1]!.image as { data: Uint8Array }).data[4 * (2 * 17 + 1)], 255)
  const version = textures[1]!.version
  terrain.writeWeights(0, { x: 1, z: 2, width: 1, depth: 1 }, [1])
  assert.equal(textures[1]!.version, version + 1, 'its own texture sent again alone')
})

test('a graph of its own naming a four of masks’ weights is dressed with them, the masks’ written', () => {
  const masks = [0, 1, 2, 3].map((k) => ({ name: `mown${k}`, mask: true }))
  const { terrain, frame, state } = bareTerrain({
    ...options,
    layers: [...masks, { name: 'grass' }],
  })
  // A graph written by hand reads the masks' weights by their public name, not by `blendLayers`.
  const g = material.graph('surface')
  const read = g.textureSample(undefined, {
    texture: g.textureParameter(
      'terrainWeights0',
      new Texture({ data: new Uint8Array(4), width: 1, height: 1 }),
    ),
    uv: g.texCoord(0),
  })
  g.output('baseColor', g.channel(read, 'r'))
  terrain.material = material.meshStandard({ graph: g })
  frame([0, 5, 0], 30)
  const held = state.held[0]!
  assert.equal((held.mesh.material as MaterialInstance).parent, terrain.material, 'dressed')
  const { textures } = held.dress
  assert.deepEqual(
    [0, 1].map((group) => group in textures),
    [true, false],
    'the four it reads, the masks’; none for the one it never names',
  )
  terrain.writeWeights(0, { x: 1, z: 2, width: 1, depth: 1 }, [1])
  assert.equal((textures[0]!.image as { data: Uint8Array }).data[4 * (2 * 17 + 1)], 255)
})

test('a terrain’s layers are its own and read-only: a page writing into them moves nothing', () => {
  const page: TerrainLayer[] = [
    { name: 'grass', physicalMaterial: { name: 'turf', friction: 0.9 } },
    { name: 'mown', mask: true },
  ]
  const { terrain } = bareTerrain({ ...options, layers: page })
  page[1]!.mask = false
  page[0]!.physicalMaterial!.friction = 0.1
  assert.deepEqual(
    [terrain.layers[1]!.mask, terrain.layers[0]!.physicalMaterial!.friction],
    [true, 0.9],
    'copies of their own',
  )
  const layer = terrain.layers[1] as TerrainLayer
  assert.throws(() => (layer.mask = false), TypeError, 'a mask stays one')
  assert.throws(() => ((layer as { minimumWeight?: number }).minimumWeight = 1), TypeError)
  assert.throws(() => (terrain.layers[0]!.physicalMaterial!.friction = 0), TypeError)
  assert.throws(() => (terrain.layers as TerrainLayer[]).push({ name: 'sand' }), TypeError)
  assert.equal(terrain.layers.length, 2)
})
