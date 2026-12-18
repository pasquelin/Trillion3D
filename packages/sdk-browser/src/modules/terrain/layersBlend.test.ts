// Painted layers, blended and masked (`layers.ts`): the blend mixes by weight, by height renormalised, alpha
// laid over; a mask layer takes none of a drawn layer's fields and dominates no quad; a terrain's layers
// are its own and read-only.
import '../../materials/graph/compilerHeld.fixture.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { MaterialInstance } from '../../../../sdk-core/src/world/material/materialInstance.ts'
import { compileGraph } from '../../materials/graph/compile.ts'
import { COLOR_SAMPLE_WGSL } from '../../materials/virtual/wgsl.ts'
import { bareTerrain } from './terrainFrame.fixture.ts'
import { blendLayers } from './layerBlend.ts'
import { checkedLayers, type TerrainLayer } from './layers.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { layers, options } from './layers.fixture.ts'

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

/** A terrain of four masks then a grass layer, worn by the graph `write` writes, framed and dressed:
 *  the terrain, its first piece's textures, and whether each of the two groups holds one. */
function fourMasksDressed(
  write: (
    g: ReturnType<typeof material.graph>,
    terrain: ReturnType<typeof bareTerrain>['terrain'],
  ) => void,
) {
  const masks = [0, 1, 2, 3].map((k) => ({ name: `mown${k}`, mask: true }))
  const { terrain, frame, state } = bareTerrain({
    ...options,
    layers: [...masks, { name: 'grass' }],
  })
  const g = material.graph('surface')
  write(g, terrain)
  terrain.material = material.meshStandard({ graph: g })
  frame([0, 5, 0], 30)
  const held = state.held[0]!
  assert.equal((held.mesh.material as MaterialInstance).parent, terrain.material, 'dressed')
  const { textures } = held.dress
  return { terrain, textures, groups: [0, 1].map((group) => group in textures) }
}

test('four masks then a layer drawn: the drawn one reads its weights, the masks’ four no texture', () => {
  const { terrain, textures, groups } = fourMasksDressed((g, terrain) =>
    // eslint-disable-next-line no-sparse-arrays
    g.output('baseColor', terrain.blendLayers(g, [, , , , g.constant(0.5, 0.5, 0.5)])),
  )
  assert.deepEqual(
    groups,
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
  // A graph written by hand reads the masks' weights by their public name, not by `blendLayers`.
  const { terrain, textures, groups } = fourMasksDressed((g) => {
    const read = g.textureSample(undefined, {
      texture: g.textureParameter(
        'terrainWeights0',
        new Texture({ data: new Uint8Array(4), width: 1, height: 1 }),
      ),
      uv: g.texCoord(0),
    })
    g.output('baseColor', g.channel(read, 'r'))
  })
  assert.deepEqual(
    groups,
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
