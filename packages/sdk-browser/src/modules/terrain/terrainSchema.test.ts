// The schema the editor and the agents read names every field a terrain is made with and every
// write and setting it takes, each tool naming its terrain; what it accepts the terrain takes,
// what it refuses the terrain refuses too.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Ajv } from 'ajv'
import { TRILLION3D_RUNTIME_TOOLS } from '../../../../sdk-core/src/llm/runtimeToolsSchema.ts'
import { TERRAIN_GRAINS } from '../../../../sdk-core/src/modules/terrain/terrainOptions.ts'
import { Terrain, type TerrainOptions } from './terrain.ts'
import { bareTerrain } from './terrainFrame.fixture.ts'
import type { TerrainRegion } from './grid.ts'
import type { TerrainPhysicalMaterial } from './layers.ts'

const tool = (name: string) => TRILLION3D_RUNTIME_TOOLS.find((t) => t.name === name)!
const validOf = (name: string) => new Ajv().compile(tool(name).parameters)

test('the create tool names every field of TerrainOptions a JSON value can carry, and its id', () => {
  const { properties, required } = tool('trillion3d_create_terrain').parameters
  // `material` is an object of the page, never JSON.
  const fields: Record<Exclude<keyof TerrainOptions, 'material'> | 'id', true> = {
    id: true,
    components: true,
    grain: true,
    quad: true,
    heights: true,
    loadingRange: true,
    layers: true,
    physicalMaterial: true,
    collision: true,
  }
  assert.deepEqual(Object.keys(properties).sort(), Object.keys(fields).sort())
  assert.deepEqual(properties.grain.enum, TERRAIN_GRAINS)
  assert.deepEqual(required, ['id', 'components'])
})

test('what the create tool accepts makes a terrain, what it refuses the terrain refuses', () => {
  const valid = validOf('trillion3d_create_terrain')
  const made = {
    id: 'land',
    components: [2, 1],
    grain: 16,
    quad: 0.5,
    loadingRange: 100,
    layers: [{ name: 'grass', physicalMaterial: { name: 'grass', friction: 0.9 } }],
    physicalMaterial: { name: 'dirt' },
    collision: false,
  }
  assert.equal(valid(made), true)
  assert.equal(new Terrain(made as unknown as TerrainOptions, () => undefined).grid.samplesX, 33)
  for (const refused of [
    { components: [2, 1], grain: 48 },
    { components: [0, 1] },
    { components: [1, 1], quad: 0 },
    { components: [1, 1], physicalMaterial: { name: 'ice', friction: -1 } },
    {
      components: [1, 1],
      layers: [{ name: 'mud', physicalMaterial: { name: 'mud', restitution: 2 } }],
    },
  ]) {
    assert.equal(valid({ id: 'land', ...refused }), false, JSON.stringify(refused))
    assert.throws(
      () => new Terrain(refused as unknown as TerrainOptions, () => undefined),
      /TERRAIN|Terrain/,
    )
  }
})

/** Every argument a terrain tool takes. */
type Args = TerrainRegion & {
  layer: number
  heights: number[]
  offsets: number[]
  weights: number[]
  holes: number[]
  present: boolean
  loadingRange: number
  physicalMaterial: TerrainPhysicalMaterial
}

/** What each tool does to a terrain, as a host dispatching it would. */
const DISPATCH: Record<string, (terrain: Terrain, a: Args) => unknown> = {
  trillion3d_write_terrain_heights: (t, a) => t.writeHeights(a, a.heights),
  trillion3d_write_terrain_offsets: (t, a) => t.writeOffsets(a, a.offsets),
  trillion3d_write_terrain_weights: (t, a) => t.writeWeights(a.layer, a, a.weights),
  trillion3d_write_terrain_holes: (t, a) => t.writeHoles(a, a.holes),
  trillion3d_set_terrain_component: (t, a) => t.setComponent(a.x, a.z, a.present),
  trillion3d_set_terrain_loading_range: (t, a) => (t.loadingRange = a.loadingRange),
  trillion3d_set_terrain_physical_material: (t, a) => (t.physicalMaterial = a.physicalMaterial),
  trillion3d_set_terrain_component_physical_material: (t, a) =>
    t.setComponentPhysicalMaterial(a.x, a.z, a.physicalMaterial),
  trillion3d_get_terrain_surface: (t, a) => t.surfaceAt(a.x, a.z),
  trillion3d_dispose_terrain: (t) => t.dispose(),
}

/** Each tool's arguments the schema accepts, and arguments of the right shape it refuses. */
const CALLS: Record<string, [Record<string, unknown>, Record<string, unknown>[]]> = {
  trillion3d_write_terrain_heights: [
    { x: 1, z: 2, width: 2, depth: 1, heights: [1, 2] },
    [{ x: -1, z: 2, width: 2, depth: 1, heights: [1, 2] }],
  ],
  trillion3d_write_terrain_offsets: [
    { x: 1, z: 2, width: 1, depth: 1, offsets: [0.1, -0.2] },
    [{ x: 1, z: 2, width: 0, depth: 1, offsets: [] }],
  ],
  trillion3d_write_terrain_weights: [
    { layer: 0, x: 1, z: 2, width: 1, depth: 1, weights: [0.5] },
    [{ layer: -1, x: 1, z: 2, width: 1, depth: 1, weights: [0.5] }],
  ],
  trillion3d_write_terrain_holes: [{ x: 0, z: 0, width: 1, depth: 1, holes: [1] }, []],
  trillion3d_set_terrain_component: [
    { x: 1, z: 0, present: false },
    [{ x: -1, z: 0, present: true }],
  ],
  trillion3d_set_terrain_loading_range: [{ loadingRange: 50 }, [{ loadingRange: 0 }]],
  trillion3d_set_terrain_physical_material: [
    { physicalMaterial: { name: 'ice', friction: 0.05, restitution: 0.1 } },
    [{ physicalMaterial: { name: 'ice', friction: -0.1 } }],
  ],
  trillion3d_set_terrain_component_physical_material: [
    { x: 1, z: 0, physicalMaterial: { name: 'mud', restitution: 0 } },
    [{ x: 1, z: 0, physicalMaterial: { name: 'mud', restitution: 1.5 } }],
  ],
  trillion3d_get_terrain_surface: [{ x: 3.5, z: 4.5 }, []],
  trillion3d_dispose_terrain: [{}, []],
}

test('every terrain tool names its terrain; what each accepts the terrain takes, what it refuses the terrain refuses', () => {
  const names = TRILLION3D_RUNTIME_TOOLS.map((t) => t.name).filter((n) => n.includes('terrain'))
  assert.deepEqual(names.sort(), ['trillion3d_create_terrain', ...Object.keys(DISPATCH)].sort())
  for (const name of Object.keys(DISPATCH)) {
    const valid = validOf(name),
      [accepted, refused] = CALLS[name]
    assert.ok(tool(name).parameters.required!.includes('id'), `${name} names its terrain`)
    assert.equal(valid({ ...accepted }), false, `${name}: no terrain named`)
    assert.equal(valid({ id: 'land', ...accepted }), true, name)
    const { terrain } = bareTerrain({ components: [2, 1], grain: 16, layers: [{ name: 'grass' }] })
    DISPATCH[name](terrain, accepted as Args)
    for (const input of refused) {
      assert.equal(valid({ id: 'land', ...input }), false, `${name}: ${JSON.stringify(input)}`)
      assert.throws(() => DISPATCH[name](terrain, input as Args), {
        code: 'INVALID_TERRAIN',
      })
    }
  }
})
