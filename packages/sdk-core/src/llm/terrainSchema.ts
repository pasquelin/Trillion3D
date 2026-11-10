import type { JsonSchemaProperty, Trillion3dTool } from './types.ts'
import {
  DEFAULT_TERRAIN_GRAIN,
  DEFAULT_TERRAIN_QUAD,
  TERRAIN_GRAINS,
} from '../contracts/terrainOptions.ts'

/** A number described as `description`, an array of them when `items` names one. */
const numbers = (description: string, item: string): JsonSchemaProperty => ({
  type: 'array',
  items: { type: 'number', description: item },
  description,
})

/** The region of a write: its first sample (or quad) and its size, on the terrain's grid. */
const regionProperties = (cells: string): Record<string, JsonSchemaProperty> => ({
  x: { type: 'integer', minimum: 0, description: `The first ${cells} along x.` },
  z: { type: 'integer', minimum: 0, description: `The first ${cells} along z.` },
  width: { type: 'integer', minimum: 1, description: `How many ${cells}s along x.` },
  depth: { type: 'integer', minimum: 1, description: `How many ${cells}s along z.` },
})

/** Every field `terrain.create` takes (`TerrainOptions`), as the editor and the agents read them. */
const terrainOptionProperties = (): Record<string, JsonSchemaProperty> => ({
  components: {
    type: 'array',
    items: { type: 'integer', minimum: 1, description: 'A count of components, above 0.' },
    minItems: 2,
    maxItems: 2,
    description: 'Components along x and along z.',
  },
  grain: {
    type: 'integer',
    enum: TERRAIN_GRAINS,
    default: DEFAULT_TERRAIN_GRAIN,
    description:
      "Quads along a component's side, 16 to 256 as a power of two (any other is refused with TERRAIN_GRAIN: the terrain never resamples). Each level of detail keeps one sample in two of the finer one.",
  },
  quad: {
    type: 'number',
    exclusiveMinimum: 0,
    default: DEFAULT_TERRAIN_QUAD,
    description: 'Metres between two neighbouring samples.',
  },
  heights: numbers(
    'The heights in metres, components[0] × grain + 1 samples along x by components[1] × grain + 1 along z, row by row along x; flat at 0 when left out.',
    'A height in metres.',
  ),
  loadingRange: {
    type: 'number',
    exclusiveMinimum: 0,
    description:
      "Metres, seen from above, from a streaming source (the view's eye, the terrain's streamingSources) past which a component is let go: neither drawn nor solid. Infinite, the default, holds every component.",
  },
})

/** The tools that make a terrain and write into it (`terrain.create`, `Terrain`). */
export const TERRAIN_TOOLS: Trillion3dTool[] = [
  {
    name: 'trillion3d_create_terrain',
    description:
      'Creates a terrain: a height field cut into components, each drawn at the level of detail its screen size asks, stitched to its neighbours, loaded and let go by distance.',
    parameters: {
      type: 'object',
      properties: /* @__PURE__ */ terrainOptionProperties(),
      required: ['components'],
      additionalProperties: false,
    },
  },
  {
    name: 'trillion3d_write_terrain_heights',
    description:
      'Writes heights over a region of samples of the terrain, in place: only the vertices they move are uploaded.',
    parameters: {
      type: 'object',
      properties: {
        ...regionProperties('sample'),
        heights: numbers(
          'width × depth heights in metres, row by row along x.',
          'A height in metres.',
        ),
      },
      required: ['x', 'z', 'width', 'depth', 'heights'],
      additionalProperties: false,
    },
  },
  {
    name: 'trillion3d_write_terrain_holes',
    description:
      'Makes quads of the terrain holes (neither drawn nor hit: caves, tunnels) or solid again.',
    parameters: {
      type: 'object',
      properties: {
        ...regionProperties('quad'),
        holes: numbers(
          'width × depth flags, row by row along x: 1 a hole, 0 solid.',
          'A flag, 0 or 1.',
        ),
      },
      required: ['x', 'z', 'width', 'depth', 'holes'],
      additionalProperties: false,
    },
  },
  {
    name: 'trillion3d_set_terrain_component',
    description:
      'Removes a component of the terrain (neither drawn nor solid, costing nothing) or puts it back.',
    parameters: {
      type: 'object',
      properties: {
        x: { type: 'integer', minimum: 0, description: 'The component along x.' },
        z: { type: 'integer', minimum: 0, description: 'The component along z.' },
        present: { type: 'boolean', description: 'Whether the component is there.' },
      },
      required: ['x', 'z', 'present'],
      additionalProperties: false,
    },
  },
]
