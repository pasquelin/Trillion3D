import type { WaterBodyOptions } from '../../../../sdk-core/src/fluids/waterBody.ts'
import type { SavedAside } from './modelAside.ts'
import type { OffsetSwitchValues } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'
import type { SceneFog } from '../../../../sdk-core/src/scene/core/fog.ts'
import type { ResolvedAtmosphere } from '../../../../sdk-core/src/scene/core/atmosphere.ts'
import type { ModuleOption } from '../../../../sdk-core/src/modules/descriptor.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { PhysicsOption } from '../../../../sdk-core/src/physics/body/engine.ts'
import type { LightShaftParameters } from '../../../../sdk-core/src/world/light/lightShaftSettings.ts'
import type { LightCloudShadowParameters } from '../../../../sdk-core/src/world/light/lightCloudShadowSettings.ts'
import type { LightShadowParameters } from '../../../../sdk-core/src/world/light/lightShadowSettings.ts'
import type { LightContactShadowParameters } from '../../../../sdk-core/src/world/light/lightContactShadowSettings.ts'
import type { LightUnits } from '../../../../sdk-core/src/scene/light/lightUnits.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { TerrainLayer, TerrainPhysicalMaterial } from '../../modules/terrain/engine.ts'

/** The name a saved scene carries, and the version of its layout this runtime writes. Version 1
 *  wrote a mesh's `castShadow` as `false` by default, which the engine never read: it is refused.
 *  Version 2 wrote the air and the fog as `atmosphere` and `fog`, and the sky light as a light
 *  node: it is read, and moved into the sky module once (`read.ts`). Versions 2 and 3 wrote a
 *  rectangle light's intensity as its radiance, before a lamp's intensity had a unit: it is read as
 *  half that many nits, the same light (`read.ts`). Versions before 5 wrote a spot's cone as an
 *  `angle` and a `penumbra` share, and a lamp that named no unit was in candelas: they are read as
 *  an outer cone, an inner cone of the angle less that share, and the unit named. Versions before
 *  6 wrote a node's `receiveShadow`, which no pass read and the engine no longer holds: it is
 *  left unread. Version 7 writes a terrain as its own kind (`SavedTerrain`), which a reader of 6
 *  would read as an empty node. */
export const SCENE_FORMAT = 'trillion3d-scene'
export const SCENE_FORMAT_VERSION = 7
/** The versions this runtime reads. */
const READ_VERSIONS: readonly number[] = [2, 3, 4, 5, 6, SCENE_FORMAT_VERSION]

/**
 * A terrain (`terrain.create`), saved as what makes it again: its options — its material by its
 * rank in `materials` — and what was written into it since, each list row by row along x; never
 * its meshes, keepers and collision, which it makes for itself. Unreal saves a landscape's
 * heightmap and weightmaps, never the render data it builds from them.
 */
export interface SavedTerrain {
  /** The components along x and z, the grid of the terrain. */
  components: [number, number]
  /** The distance between two samples, in metres. */
  grain: number
  /** The grains a quad spans along a side. */
  quad: number
  /** Every sample's height, metres. */
  heights: number[]
  /** Every sample's horizontal offset, x then z, metres; absent, none written. */
  offsets?: number[]
  /** Every quad's hole flag; absent, no hole. */
  holes?: number[]
  /** The ranks of the components absent (`Terrain.setComponent`); absent, every one present. */
  absent?: number[]
  /** The layers, in the order of the bytes of `weights`. */
  layers: TerrainLayer[]
  /** Every sample's weights, a byte a layer; absent, no layer. */
  weights?: number[]
  /** The physical material of the whole terrain; absent, none is named. */
  physicalMaterial?: TerrainPhysicalMaterial
  /** Each component's physical material, `null` for none; absent, none names one. */
  componentMaterials?: (TerrainPhysicalMaterial | null)[]
  /** Metres; absent, infinite — as is `null`, which JSON wrote of an infinite range in saves made
   *  before the field was left out. */
  loadingRange?: number | null
  /** A terrain without collision; absent, it has one. */
  collision?: false
  /** The rank of the terrain's material in `materials`. */
  material: number
}

/** What a save reads of a terrain (`Terrain._saved`), or of one a saved scene declared while its
 *  module was off (`DeclaredTerrain._saved`, written back as read): its saved form, its material
 *  itself; and how it leaves its world (`dispose`). */
export type SavedTerrainSource = Object3D & {
  readonly isTerrain?: true
  readonly isDeclaredTerrain?: true
  _saved(): Omit<SavedTerrain, 'material'> & { material: Material }
  dispose(): void
}

/** Whether `o` is a terrain, built (`Terrain`) or declared while its module was off
 *  (`DeclaredTerrain`): saved as one, and ended as one. */
export const isSavedTerrain = (o: Object3D): o is SavedTerrainSource =>
  !!((o as SavedTerrainSource).isTerrain || (o as SavedTerrainSource).isDeclaredTerrain)

/** A geometry: the family call that built it, or its vertices when no call can build it again. */
export interface SavedGeometry {
  /** The family member and every argument it was built with. */
  recipe?: { type: string; args: (number | boolean)[] }
  /** Each per-vertex list, when no call builds the shape again. */
  attributes?: Record<
    string,
    { itemSize: number; array: number[]; type: string; normalized: boolean }
  >
  /** Which vertices make each triangle. */
  index?: number[]
  /** Index ranges drawn with one material each. */
  groups?: { start: number; count: number; materialIndex: number }[]
  /** `'host'` for a loaded scene's vertices, read at their value (`Geometry._owner`); unset for
   *  the world's. */
  owner?: 'host'
}

/** A material: its kind and every parameter, colours as linear `[r, g, b]`. */
export interface SavedMaterial {
  /** The kind the material was made as: `'meshStandard'`, `'meshBasic'`… */
  kind: string
  /** Every parameter by name. */
  parameters: Record<string, unknown>
}

/** Where a node or the eye stands and how it is turned, from its parent. */
export interface SavedPose {
  /** Where it stands. */
  position: number[]
  /** How it is turned, as a quaternion. */
  quaternion: number[]
  /** The order its Euler angles turn in (`Object3D.rotation.order`); absent, `'XYZ'`. */
  rotationOrder?: string
  /** Which way is up for `lookAt` (`Object3D.up`); absent, +Y. */
  up?: number[]
}

/**
 * A body a water exclusion volume names: its rank in the saved tree read depth first (a node of the tree's first top node has
 * rank 0); a node a loaded model's file carried (never saved, the file brings it back), by the rank of the model and the node's
 * name (`getObjectByName`); `null` for a node outside the saved tree, which the list keeps in its place and reads back as a node
 * that is in no scene.
 */
export type SavedWaterBody = number | { model: number; name: string } | null

/** A node: its pose and what it is — a group, a mesh, a light or a loaded model — and below it. */
export interface SavedNode extends SavedPose, OffsetSwitchValues {
  /** What the node is. */
  kind: 'object' | 'group' | 'mesh' | 'light' | 'model' | 'waterExclusion' | 'terrain'
  /** Its name. */
  name: string
  /** How it is stretched on each axis. */
  scale: number[]
  /** Whether it is drawn. */
  visible: boolean
  /** Whether it casts shadows. */
  castShadow: boolean
  /** Whether its surface stays out of the lights' shadow maps; absent, it is drawn into them. */
  castsShadowMaps?: false
  /** Whether it is a far-field object, which the primed depth pyramid draws; absent, it is not. */
  farField?: true
  /** Which of two objects shows where their surfaces meet (`Object3D.renderOrder`): the greater is
   *  laid last among see-through things and decals, and shows where two faces lie in one plane. */
  renderOrder: number
  /** The page's own data, as JSON. */
  userData: Record<string, unknown>
  /** The nodes below it, in order. */
  children: SavedNode[]
  /** Ranks in `geometries` and `materials`, how the triangles are read, and a sprite's centre. */
  mesh?: {
    geometry: number
    material: number | number[]
    primitive: string
    center?: [number, number]
    /** The fields of the mesh's water body (`Mesh.waterBody`), those it sets. */
    waterBody?: WaterBodyOptions
  }
  /** A water exclusion volume's mode, and the nodes whose water bodies it names (`SavedWaterBody`), in the order it lists them. */
  waterExclusion?: {
    mode: 'allExceptListed' | 'onlyListed'
    bodies: SavedWaterBody[]
  }
  /** A light's kind, colours, numbers, aim and probe coefficients. */
  light?: {
    kind: string
    color: [number, number, number]
    groundColor: [number, number, number]
    values: Record<string, number>
    target: [number, number, number]
    sh: number[] | null
    /** A directional light left out of the atmosphere's candidates; absent, it is one. */
    atmosphereSun?: false
    /** A directional light set to the atmosphere's second light; absent, it is for the first. */
    atmosphereSunIndex?: 1
    /** A light whose shadow-on-fog setting is against its kind's default (`Light.shadowsFog`);
     *  absent, the default. */
    shadowsFog?: boolean
    /** A light whose mobility is not the default (`Light.mobility`); absent, `stationary`. */
    mobility?: 'static' | 'movable'
    /** A point or spot light taken off the inverse square (`Light.inverseSquared`); absent, it falls
     *  off as the inverse square. */
    inverseSquared?: false
    /** The unit a point, spot or rectangle light's intensity is written in (`Light.intensityUnits`)
     *  when it is not the default; absent, the default (`DEFAULT_LIGHT_UNITS`). */
    intensityUnits?: LightUnits
    /** A light whose colour follows its temperature (`Light.useTemperature`); absent, it does not. */
    useTemperature?: true
    /** A light that shines through the subsurface-profile surfaces it shadows (`Light.transmission`);
     *  absent, it does not. */
    transmission?: true
    /** A light that draws a deep shadow of the hair strands it reaches (`Light.castHairDeepShadow`);
     *  absent, it does not. */
    castHairDeepShadow?: true
    /** A directional light whose shadow shades the air (`Light.shadowsAir`); absent, it does not. */
    shadowsAir?: true
    /** A directional light whose air transmittance is read per surface point
     *  (`Light.transmittancePerPixel`); absent, it is not. */
    transmittancePerPixel?: true
    /** A directional light's sun-disk tint (`Light.sunDiskTint`) when it is not white. */
    sunDiskTint?: [number, number, number]
    /** The light shaft settings (`Light.shaft*`) that differ from their defaults; absent, none. */
    shafts?: LightShaftParameters
    /** The cloud shadow settings (`Light.cloudShadow*`) that differ from their defaults; absent, none. */
    cloudShadows?: LightCloudShadowParameters
    /** The contact shadow settings (`Light.contactShadow*`) that differ from their defaults; absent,
     *  none. */
    contactShadows?: LightContactShadowParameters
    /** The shadow settings (`Light.shadow*`, `Light.farShadow*`, `Light.distanceField*`) that differ
     *  from their defaults; absent, none. */
    shadows?: LightShadowParameters
    /** The light function the light wears (`Light.lightFunction`): its material's rank in
     *  `materials`, and the settings that differ from their defaults; absent, none. */
    lightFunction?: {
      material: number
      lightFunctionScale?: [number, number, number]
      lightFunctionFadeDistance?: number
      lightFunctionDisabledBrightness?: number
      lightFunctionConeAngle?: number
    }
  }
  /** A compiled model, by the manifest address it was loaded from: never inlined; `collision`
   *  false when it is decoration (`LoadedModel.collision`), `noCollision` its file's nodes set to
   *  collide with nothing (`LoadedModel.setNodeCollision`), by rank and name, where there are any:
   *  a file compiled again finds each by its name where its rank names another (`readAside`). */
  model?: { url: string; collision?: false; noCollision?: SavedAside[] }
  /** The node's body, as its `physics` declares it: a mesh's, a group's — any node the simulation
   *  makes one of, written and read by one rule. A reader before groups held bodies drops a
   *  group's; one the node's `physics` refuses is reported and left out, the node read bodiless
   *  (`readBody`); absent, none. */
  physics?: PhysicsOption
  /** A terrain, as what makes it again. */
  terrain?: SavedTerrain
}

/** The camera a scene was saved with: its pose, projection and optics. */
export interface SavedCamera extends SavedPose {
  /** Perspective or orthographic. */
  projection: 'perspective' | 'orthographic'
  /** Field, near, far, zoom and box, by name. */
  optics: Record<string, number>
  /** An orthographic box widened to the picture's shape (`fitAspect`); absent when off. */
  fitAspect?: boolean
}

/** A scene as `scene.toJSON` writes it and `scene.fromJSON` reads it: plain JSON. */
export interface SavedScene {
  /** Always `'trillion3d-scene'`. */
  format: typeof SCENE_FORMAT
  /** The version of this layout; one this runtime does not read is refused. */
  formatVersion: number
  /** The background colour, or `null`. */
  background: [number, number, number] | null
  /** The sky module's word as the scene held it (`scene.sky`); absent, none. */
  sky?: ModuleOption
  /** Version 2 only: the fog, its colour in linear components, or `null`. */
  fog?: SceneFog | null
  /** Version 2 only: the atmosphere, every field set; absent, none. */
  atmosphere?: ResolvedAtmosphere
  /** The camera saved with the scene, or `null`. */
  camera: SavedCamera | null
  /** Every shape, once, however many meshes wear it. */
  geometries: SavedGeometry[]
  /** Every material, once, however many meshes wear it. */
  materials: SavedMaterial[]
  /** The scene's top nodes, in order. */
  children: SavedNode[]
}

/** Refuses what is not a saved scene of the version this runtime reads, by name. */
export function assertSavedScene(value: unknown): asserts value is SavedScene {
  const saved = value as Partial<SavedScene> | null
  if (saved?.format !== SCENE_FORMAT || !READ_VERSIONS.includes(saved.formatVersion as number))
    throw new EngineError(
      'UNSUPPORTED_SCENE_FORMAT',
      `Not a saved scene of version ${READ_VERSIONS.join(' or ')}`,
      { format: saved?.format, formatVersion: saved?.formatVersion },
    )
}

/** Refuses a scene holding what a saved scene cannot store. */
export function notSavable(what: string, details: Record<string, unknown> = {}): never {
  throw new EngineError('SCENE_NOT_SAVABLE', `A saved scene cannot store ${what}`, details)
}
