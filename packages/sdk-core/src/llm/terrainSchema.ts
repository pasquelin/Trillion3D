import type { JsonSchemaProperty, Trillion3dTool } from './types.ts'
import {
  DEFAULT_TERRAIN_GRAIN,
  DEFAULT_TERRAIN_QUAD,
  MAX_TERRAIN_LAYERS,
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
      "Metres, seen from above, from a streaming source (the eye of every view the world draws, the terrain's streamingSources) past which a component is let go: neither drawn nor solid. Infinite, the default, holds every component.",
  },
  layers: {
    type: 'array',
    maxItems: MAX_TERRAIN_LAYERS,
    items: {
      type: 'object',
      description: 'A painted layer.',
      properties: {
        name: { type: 'string', description: 'Its name.' },
        blend: {
          type: 'string',
          enum: ['weight', 'height', 'alpha'],
          default: 'weight',
          description:
            "How the surface mixes it: by its weight, by its weight raised by its height and renormalised, or laid over the others by its weight (the reference's LB_WeightBlend, LB_HeightBlend, LB_AlphaBlend).",
        },
        physicalMaterial: physicalMaterialProperty(
          'What its quads are made of where it dominates.',
        ),
        minimumWeight: {
          type: 'number',
          minimum: 0,
          maximum: 1,
          default: 0,
          description:
            'The least weight, 0 to 1, that lets it dominate a quad for the physics (MinimumCollisionRelevanceWeight).',
        },
      },
      required: ['name'],
    },
    description:
      'Its painted layers, at most 16, a weight a sample each: one RGBA texture a four layers per component.',
  },
  physicalMaterial: physicalMaterialProperty(
    'What its quads are made of where no layer dominates and their component names nothing.',
  ),
  collision: {
    type: 'boolean',
    default: true,
    description:
      'Whether its components are solid: each loaded one a static height field body of its samples, each quad of its dominant layer physical material, its holes passed through by bodies, rays and the character.',
  },
})

/** A physical material: its name (`surfaceAt` gives it back), its friction and restitution. */
function physicalMaterialProperty(description: string): JsonSchemaProperty {
  return {
    type: 'object',
    description,
    properties: {
      name: {
        type: 'string',
        description:
          'Its name, which surfaceAt gives back at the point a ray or a contact met: a footstep sound, a tyre grip.',
      },
      friction: { type: 'number', minimum: 0, description: 'Friction, 0 and up.' },
      restitution: {
        type: 'number',
        minimum: 0,
        maximum: 1,
        description: 'Restitution (bounciness), 0 to 1.',
      },
    },
    required: ['name'],
  }
}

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
    name: 'trillion3d_write_terrain_weights',
    description:
      'Paints a layer of the terrain: its weights, 0 to 1, over a region of samples; the components there read them at the next frame.',
    parameters: {
      type: 'object',
      properties: {
        layer: { type: 'integer', minimum: 0, description: 'The layer, by its rank.' },
        ...regionProperties('sample'),
        weights: numbers('width × depth weights, 0 to 1, row by row along x.', 'A weight, 0 to 1.'),
      },
      required: ['layer', 'x', 'z', 'width', 'depth', 'weights'],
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
