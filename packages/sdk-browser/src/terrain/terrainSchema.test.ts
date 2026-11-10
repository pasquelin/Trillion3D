// The schema the editor and the agents read names every field a terrain is made with, and what it
// accepts makes a terrain; what it refuses, the terrain refuses too.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Ajv } from 'ajv'
import { TRILLION3D_RUNTIME_TOOLS } from '../../../sdk-core/src/llm/runtimeToolsSchema.ts'
import { TERRAIN_GRAINS } from '../../../sdk-core/src/contracts/terrainOptions.ts'
import { Terrain, type TerrainOptions } from './terrain.ts'

const tool = (name: string) => TRILLION3D_RUNTIME_TOOLS.find((t) => t.name === name)!

test('the create tool names every field of TerrainOptions a JSON value can carry', () => {
  const { properties } = tool('trillion3d_create_terrain').parameters
  // `material` is an object of the page, never JSON.
  const fields: Record<Exclude<keyof TerrainOptions, 'material'>, true> = {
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
})

test('what the create tool accepts makes a terrain, what it refuses the terrain refuses', () => {
  const valid = new Ajv().compile(tool('trillion3d_create_terrain').parameters)
  const made = {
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
  ]) {
    assert.equal(valid(refused), false, JSON.stringify(refused))
    assert.throws(
      () => new Terrain(refused as unknown as TerrainOptions, () => undefined),
      /TERRAIN|Terrain/,
    )
  }
})
