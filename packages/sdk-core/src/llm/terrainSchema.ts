import type { JsonSchemaProperty, Trillion3dTool } from './types.ts'
import {
  DEFAULT_TERRAIN_GRAIN,
  DEFAULT_TERRAIN_QUAD,
  MAX_TERRAIN_LAYERS,
  TERRAIN_GRAINS,
} from '../modules/terrain/llm.ts'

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

/** A component of the terrain, by its place on the grid. */
const componentProperties = (): Record<string, JsonSchemaProperty> => ({
  x: { type: 'integer', minimum: 0, description: 'The component along x.' },
  z: { type: 'integer', minimum: 0, description: 'The component along z.' },
})

/** A physical material: its name (`surfaceAt` gives it back), its friction and restitution, and
 *  what a tyre leaves on it (its rubber and print), as the terrain checks them
 *  (`checkedPhysicalMaterial`). */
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
      rubber: {
        type: 'number',
        minimum: 0,
        maximum: 1,
        description:
          "The share of a sliding tyre's rubber it keeps, 0 to 1: 1 a road (the default), near 0 sand, snow or mud.",
      },
      print: {
        type: 'number',
        minimum: 0,
        maximum: 1,
        description:
          'The share of print a loaded tyre or track presses into it, 0 to 1: 0 a hard ground (the default), up to 1 deep mud.',
      },
    },
    required: ['name'],
  }
}

/** A painted layer of `TerrainOptions.layers`. */
const layerProperty = (): JsonSchemaProperty => ({
  type: 'object',
  description: 'A painted layer.',
  properties: {
    name: { type: 'string', description: 'Its name.' },
    mask: {
      type: 'boolean',
      default: false,
      description:
        "A layer painted only to be read by what names it (a grass's layer or heightLayer: a mown strip, a path), never drawn: blendLayers takes no input for it, it dominates no quad, and it takes no blend, physicalMaterial nor minimumWeight.",
    },
    blend: {
      type: 'string',
      enum: ['weight', 'height', 'alpha'],
      default: 'weight',
      description:
        'How the surface mixes it: by its weight, by its weight raised by its height and renormalised, or laid over the others by its weight.',
    },
    physicalMaterial: physicalMaterialProperty('What its quads are made of where it dominates.'),
    minimumWeight: {
      type: 'number',
      minimum: 0,
      maximum: 1,
      default: 0,
      description: 'The least weight, 0 to 1, that lets it dominate a quad for the physics.',
    },
  },
  required: ['name'],
})

/** The range from a streaming source past which a component is let go. */
const loadingRangeProperty = (): JsonSchemaProperty => ({
  type: 'number',
  exclusiveMinimum: 0,
  description:
    'Metres, seen from above, from a streaming source (the eye of every view the world draws while worldStreamingCameraSource is on, each shape of each source the page added with world.partition().addSource that asks the cells activated, times its rangeScale or its own radius) past which a component is let go: neither drawn nor solid. Infinite, the default, holds every component.',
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
  loadingRange: loadingRangeProperty(),
  layers: {
    type: 'array',
    maxItems: MAX_TERRAIN_LAYERS,
    items: layerProperty(),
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

/** A tool acting on the terrain its `id` names, its other `properties` after it, `required` with
 *  it. */
const terrainTool = (
  name: string,
  description: string,
  properties: Record<string, JsonSchemaProperty>,
  required: readonly string[] = Object.keys(properties),
): Trillion3dTool => ({
  name,
  description,
  parameters: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'The terrain, by the identifier it was created with.' },
      ...properties,
    },
    required: ['id', ...required],
    additionalProperties: false,
  },
})

/** The tools that make a terrain, each naming it by its `id` as a light's do. */
const makingTools = (): Trillion3dTool[] => [
  {
    name: 'trillion3d_create_terrain',
    description:
      'Creates a terrain: a height field cut into components, each drawn at the level of detail its screen size asks, stitched to its neighbours, loaded and let go by distance.',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'A unique identifier for the terrain, which the other terrain tools name.',
        },
        ...terrainOptionProperties(),
      },
      required: ['id', 'components'],
      additionalProperties: false,
    },
  },
  terrainTool(
    'trillion3d_dispose_terrain',
    'Removes a terrain from its world: every component let go, its meshes, resources and bodies.',
    {},
  ),
]

/** The tools that write into a terrain's samples and quads. */
const writingTools = (): Trillion3dTool[] => [
  terrainTool(
    'trillion3d_write_terrain_heights',
    'Writes heights over a region of samples of the terrain, in place: only the vertices they move are uploaded.',
    {
      ...regionProperties('sample'),
      heights: numbers(
        'width × depth heights in metres, row by row along x.',
        'A height in metres.',
      ),
    },
  ),
  terrainTool(
    'trillion3d_write_terrain_offsets',
    'Moves samples of the terrain sideways over a region: drawn where they move, the collision staying on the grid.',
    {
      ...regionProperties('sample'),
      offsets: numbers(
        'width × depth pairs, row by row along x: each sample moved along x then along z, in metres.',
        'An offset in metres.',
      ),
    },
  ),
  terrainTool(
    'trillion3d_write_terrain_weights',
    'Paints a layer of the terrain: its weights, 0 to 1, over a region of samples; the components there read them at the next frame.',
    {
      layer: { type: 'integer', minimum: 0, description: 'The layer, by its rank.' },
      ...regionProperties('sample'),
      weights: numbers('width × depth weights, 0 to 1, row by row along x.', 'A weight, 0 to 1.'),
    },
  ),
  terrainTool(
    'trillion3d_write_terrain_holes',
    'Makes quads of the terrain holes (neither drawn nor hit: caves, tunnels) or solid again.',
    {
      ...regionProperties('quad'),
      holes: numbers(
        'width × depth flags, row by row along x: 1 a hole, 0 solid.',
        'A flag, 0 or 1.',
      ),
    },
  ),
]

/** The tools that set a terrain's components, streaming and matter, and read what it is made of. */
const settingTools = (): Trillion3dTool[] => [
  terrainTool(
    'trillion3d_set_terrain_component',
    'Removes a component of the terrain (neither drawn nor solid, costing nothing) or puts it back.',
    {
      ...componentProperties(),
      present: { type: 'boolean', description: 'Whether the component is there.' },
    },
  ),
  terrainTool(
    'trillion3d_set_terrain_loading_range',
    'Sets how far from a source a terrain holds its components.',
    {
      loadingRange: loadingRangeProperty(),
    },
  ),
  terrainTool(
    'trillion3d_set_terrain_physical_material',
    "Sets what the terrain's quads are made of where no layer dominates and their component names nothing; left out, the world's default matter.",
    { physicalMaterial: physicalMaterialProperty('What the quads are made of.') },
    [],
  ),
  terrainTool(
    'trillion3d_set_terrain_component_physical_material',
    "Sets what one component's quads are made of where no layer dominates, over the terrain's; left out, the terrain's again.",
    {
      ...componentProperties(),
      physicalMaterial: physicalMaterialProperty("What the component's quads are made of."),
    },
    ['x', 'z'],
  ),
  terrainTool(
    'trillion3d_get_terrain_surface',
    'Reads what the terrain is made of under a point: its quad, the layer dominating it and its physical material; nothing off the terrain, over a hole or an absent component.',
    {
      x: { type: 'number', description: "The point along x, metres in the terrain's own frame." },
      z: { type: 'number', description: "The point along z, metres in the terrain's own frame." },
    },
  ),
]

/** The tools that make a terrain, write into it, set it and read it (`terrain.create`, `Terrain`),
 *  each naming its terrain. */
export const TERRAIN_TOOLS: Trillion3dTool[] = /* @__PURE__ */ (() => [
  ...makingTools(),
  ...writingTools(),
  ...settingTools(),
])()
