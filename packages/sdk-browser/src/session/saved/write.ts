import { isTexture } from '../../../../sdk-core/src/texture/contract.ts'
import { heldFolders } from '../../geometry/streaming/heldFolders.ts'
import { offsetSwitchesSet } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { jsonCopy } from '../../../../sdk-core/src/runtime/jsonCopy.ts'
import { DEFAULT_LIGHT_UNITS } from '../../../../sdk-core/src/scene/light/lightUnits.ts'
import type { ModuleOption } from '../../../../sdk-core/src/modules/descriptor.ts'
import { heldParameters } from '../../../../sdk-core/src/world/material/material.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Sprite } from '../../../../sdk-core/src/world/object/sprite.ts'
import type { WaterExclusionVolume } from '../../../../sdk-core/src/world/object/waterExclusionVolume.ts'
import type { Light } from '../../../../sdk-core/src/world/light/light.ts'
import { tintSet } from '../../../../sdk-core/src/world/light/lightAirSettings.ts'
import { settingsSet } from '../../../../sdk-core/src/world/light/lightShaftSettings.ts'
import { settingsSet as cloudShadowSettingsSet } from '../../../../sdk-core/src/world/light/lightCloudShadowSettings.ts'
import { settingsSet as shadowSettingsSet } from '../../../../sdk-core/src/world/light/lightShadowSettings.ts'
import { LIGHT_PATTERN_DEFAULTS } from '../../../../sdk-core/src/scene/light/lightPattern.ts'
import { settingsSet as contactShadowSettingsSet } from '../../../../sdk-core/src/world/light/lightContactShadowSettings.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Color } from '../../../../sdk-core/src/world/math/color.ts'
import type { LoadedModel } from '../world/models/loadedModel.ts'
import { savedAside } from './modelAside.ts'
import { isHelper } from '../world/helperMark.ts'
import { isInternal } from '../../../../sdk-core/src/world/object/internalNode.ts'
import { hasBody } from '../../physics/bodies/engine.ts'
import { savedPhysics } from './physics.ts'
import {
  notSavable,
  SCENE_FORMAT,
  SCENE_FORMAT_VERSION,
  type SavedCamera,
  type SavedGeometry,
  type SavedMaterial,
  type SavedNode,
  type SavedWaterBody,
  type SavedPose,
  type SavedScene,
  type SavedTerrainSource,
  isSavedTerrain,
} from './format.ts'

type SceneLike = Object3D & {
  background: unknown
  environment: unknown
  sky?: ModuleOption
}

/** A linear colour, or a point a light aims at. */
type Triple = [number, number, number]
const rgb = (c: Color): Triple => [c.r, c.g, c.b]
/** A plain copy of JSON-shaped data: what the page stored in `userData` or a parameter; a
 *  `null` stays `null` (a cleared parameter), `undefined` stays unset. */
const plain = <T>(value: T): T => (value === undefined ? value : jsonCopy(value))

/** The sky word as plain data: the numbers of a typed array (a cubemap's texels, the fog's or the
 *  sky light's) are saved as an array of them, which reads back as the picture they are; a texture
 *  (a backdrop's picture), however deep, cannot be stored, as a material's cannot: refused, named
 *  by its path in the word (`backdrop.map`). */
function plainSky(sky: unknown) {
  const paths = new Map<unknown, string>()
  return JSON.parse(
    JSON.stringify(sky, function (this: unknown, key: string, value: unknown) {
      const above = paths.get(this),
        path = above ? `${above}.${key}` : key
      if (isTexture(value)) notSavable('a texture', { sky: path })
      if (ArrayBuffer.isView(value)) return Array.from(value as unknown as ArrayLike<number>)
      if (value && typeof value === 'object') paths.set(value, path)
      return value
    }),
  )
}

/** The shape: its family call while it still holds, its vertices otherwise. */
function saveGeometry(g: Geometry): SavedGeometry {
  if (g.recipe) return { recipe: plain(g.recipe) as SavedGeometry['recipe'] }
  const attributes: SavedGeometry['attributes'] = {}
  for (const [name, attribute] of Object.entries(g.attributes)) {
    // A view of an interleaved buffer is stored as its own numbers, not the whole pack.
    const a = attribute.kind === 'attribute' ? attribute : attribute.clone()
    attributes[name] = {
      itemSize: a.itemSize,
      array: Array.from(a.array),
      type: a.array.constructor.name,
      normalized: a.normalized,
    }
  }
  const index = g.index ? Array.from(g.index.array) : undefined
  const groups = g.groups.map((group) => ({ ...group }))
  return { attributes, index, groups, owner: g._owner === 'host' ? 'host' : undefined }
}

/** The matter: its kind and each parameter it holds, none it leaves unset (`undefined`, or a map
 *  written `null`); a texture or a shader cannot be stored. */
function saveMaterial(m: Material): SavedMaterial {
  if (m.kind === 'shader') notSavable('a shader material')
  const parameters: Record<string, unknown> = {}
  for (const [name, value] of heldParameters(m)) {
    if (isTexture(value)) notSavable('a texture', { parameter: name })
    parameters[name] = (value as { isColor?: boolean } | null)?.isColor
      ? rgb(value as Color)
      : plain(value)
  }
  return { kind: m.kind, parameters }
}

/** Where `o` stands and how it is turned; its Euler order and its up only where they are not the
 *  defaults. */
function savePose(o: Object3D): SavedPose {
  return {
    position: o.position.toArray(),
    quaternion: o.quaternion.toArray(),
    ...(o.rotation.order === 'XYZ' ? {} : { rotationOrder: o.rotation.order }),
    ...(o.up.x === 0 && o.up.y === 1 && o.up.z === 0 ? {} : { up: o.up.toArray() }),
  }
}

/** The camera's pose and optics. */
function saveCamera(camera: Camera): SavedCamera {
  return {
    projection: camera.projection,
    ...savePose(camera),
    optics: { ...camera._optics },
    ...(camera.fitAspect && { fitAspect: true }),
  }
}

/**
 * A scene as plain JSON (`format.ts`): its hierarchy and poses, each shape by the call that built
 * it, each material by its parameters, lights, the background and fog, a loaded model by its
 * manifest address, and `camera` when one is given. Shapes and materials worn by several meshes
 * are stored once. `helper` marks are left out: they are how a scene is worked on, not what it is.
 */
export function saveScene(scene: SceneLike, camera?: Camera): SavedScene {
  const background = scene.background as Color | null
  if (scene.environment) notSavable('a picture environment')
  const tables: Tables = {
    geometries: new Map(),
    materials: new Map(),
    ranks: new Map(),
    volumes: [],
  }
  const children = writtenChildren(scene).map((c) => saveNode(c, tables))
  // The bodies a volume names are found in the tree just saved: each stays in its place in the list, whatever it is.
  for (const [saved, volume] of tables.volumes)
    saved.waterExclusion!.bodies = volume.bodies.map((body) => savedWaterBody(body, tables.ranks))
  return {
    format: SCENE_FORMAT,
    formatVersion: SCENE_FORMAT_VERSION,
    background: background && rgb(background),
    ...(scene.sky != null && { sky: plainSky(scene.sky) as ModuleOption }),
    camera: camera ? saveCamera(camera) : null,
    geometries: [...tables.geometries.keys()].map(saveGeometry),
    materials: [...tables.materials.keys()].map(saveMaterial),
    children,
  }
}

/** The reference to a water body `body` in the tree saved (`SavedWaterBody`): its rank, else the model whose file carried it, else none. */
function savedWaterBody(body: Object3D, ranks: ReadonlyMap<Object3D, number>): SavedWaterBody {
  const own = ranks.get(body)
  if (own !== undefined) return own
  for (let up = body.parent; up; up = up.parent) {
    const at = ranks.get(up)
    if (at === undefined) continue
    // The first node up the chain that was saved: a model's file brings its nodes back, found by name.
    const model = up as LoadedModel
    return model.isLoadedModel && model.getObjectByName(body.name) === body
      ? { model: at, name: body.name }
      : null
  }
  return null
}

/** The shapes and materials a save stores once, each at the rank it was first met at. */
type Tables = {
  geometries: Map<Geometry, number>
  materials: Map<Material, number>
  /** The rank of each node saved, depth first. */
  ranks: Map<Object3D, number>
  /** The water exclusion volumes saved, their bodies filled once the whole tree has its ranks. */
  volumes: [SavedNode, WaterExclusionVolume][]
}

const rank = <T>(table: Map<T, number>, item: T) => {
  if (!table.has(item)) table.set(item, table.size)
  return table.get(item)!
}

/** The children of `o` a save or an export writes: no `helper` mark, nothing a node made for itself
 *  (`markInternal`: a terrain's meshes, which the terrain makes again), nothing a loaded model's
 *  file carried — it comes back with the model —; what the page placed under a model or a terrain
 *  is written like any child. */
export function writtenChildren(o: Object3D) {
  const model = o as LoadedModel
  return o.children.filter(
    (c) => !isHelper(c) && !isInternal(c) && !(model.isLoadedModel && model._fromFile(c)),
  )
}

/** What `o` is saved as: a terrain built, or one declared while its module was off, as a terrain. */
function kindOf(o: Object3D): SavedNode['kind'] {
  if ((o as Mesh).isMesh) return 'mesh'
  if ((o as Light).isLight) return 'light'
  if ((o as LoadedModel).isLoadedModel) return 'model'
  if ((o as WaterExclusionVolume).isWaterExclusionVolume) return 'waterExclusion'
  if (isSavedTerrain(o)) return 'terrain'
  return (o as { isGroup?: boolean }).isGroup ? 'group' : 'object'
}

/** One node and its subtree, `helper` marks and what a node made for itself left out; a terrain
 *  as its own kind, which makes it again (`SavedTerrain`). */
function saveNode(o: Object3D, tables: Tables): SavedNode {
  const mesh = o as Mesh,
    lamp = o as Light,
    model = o as LoadedModel,
    volume = o as WaterExclusionVolume,
    land = o as SavedTerrainSource
  tables.ranks.set(o, tables.ranks.size)
  const saved: SavedNode = {
    kind: kindOf(o),
    name: o.name,
    ...savePose(o),
    scale: o.scale.toArray(),
    visible: o.visible,
    castShadow: o.castShadow,
    ...(o.castsShadowMaps ? {} : { castsShadowMaps: false as const }),
    ...(o.farField ? { farField: true as const } : {}),
    ...offsetSwitchesSet(o),
    renderOrder: o.renderOrder,
    userData: plain(o.userData),
    children: writtenChildren(o).map((c) => saveNode(c, tables)),
  }
  if (saved.kind === 'terrain') {
    const { material, ...made } = land._saved()
    saved.terrain = { ...made, material: rank(tables.materials, material) }
  }
  if (mesh.isMesh) saveMesh(saved, mesh, tables)
  // The body of any node that holds one, by the simulation's own rule (`hasBody`) — a mesh's, a
  // group's; the reader sets it back through its `physics` accessor.
  if (hasBody(o)) saved.physics = plain(savedPhysics(o.physics))
  if (lamp.isLight) saved.light = saveLight(lamp, tables)
  if (model.isLoadedModel) saved.model = savedModel(model)
  if (volume.isWaterExclusionVolume) {
    saved.waterExclusion = { mode: volume.mode, bodies: [] }
    tables.volumes.push([saved, volume])
  }
  return saved
}

/** A compiled model by its address, and what of it does not collide: all of it, or its nodes set
 *  aside, by rank and name (`savedAside`). A model compiled in the page has no address that
 *  outlives it — its files are held by the world that loaded it, under one of the engine's own
 *  (`held://`) —: refused, as a texture made by code is. */
function savedModel(model: LoadedModel): NonNullable<SavedNode['model']> {
  const url = model.record.manifestUrl
  if (heldFolders.holds(url))
    notSavable(
      'a model compiled in the page: its files live in this page alone; serve them and load ' +
        'the model by their address to save it',
      { name: model.name },
    )
  const aside = savedAside(model)
  return {
    url,
    ...(model.collision === false && { collision: false as const }),
    ...(aside.length > 0 && { noCollision: aside }),
  }
}

/** A light's kind, colours, numbers and aim, and each setting it holds against its default. */
function saveLight(lamp: Light, { materials }: Tables): NonNullable<SavedNode['light']> {
  const shafts = settingsSet(lamp)
  const cloudShadows = cloudShadowSettingsSet(lamp)
  const contactShadows = contactShadowSettingsSet(lamp)
  const shadows = shadowSettingsSet(lamp)
  return {
    kind: lamp.kind,
    color: rgb(lamp.color),
    groundColor: rgb(lamp.groundColor),
    values: { ...lamp._values },
    target: lamp.target.position.toArray() as Triple,
    sh: lamp.sh ? [...lamp.sh] : null,
    ...(lamp.atmosphereSun ? {} : { atmosphereSun: false as const }),
    ...(lamp.atmosphereSunIndex ? { atmosphereSunIndex: lamp.atmosphereSunIndex } : {}),
    ...(lamp.shadowsFog === (lamp.kind === 'directional') ? {} : { shadowsFog: lamp.shadowsFog }),
    ...(lamp.mobility === 'stationary' ? {} : { mobility: lamp.mobility }),
    ...(lamp.inverseSquared ? {} : { inverseSquared: false as const }),
    ...(lamp.intensityUnits === DEFAULT_LIGHT_UNITS ? {} : { intensityUnits: lamp.intensityUnits }),
    ...(lamp.useTemperature ? { useTemperature: true as const } : {}),
    ...(lamp.transmission ? { transmission: true as const } : {}),
    ...(lamp.castHairDeepShadow ? { castHairDeepShadow: true as const } : {}),
    ...(lamp.shadowsAir ? { shadowsAir: true as const } : {}),
    ...(lamp.transmittancePerPixel ? { transmittancePerPixel: true as const } : {}),
    ...(tintSet(lamp) ? { sunDiskTint: rgb(tintSet(lamp)!) } : {}),
    ...(Object.keys(shafts).length ? { shafts } : {}),
    ...(Object.keys(cloudShadows).length ? { cloudShadows } : {}),
    ...(Object.keys(contactShadows).length ? { contactShadows } : {}),
    ...(Object.keys(shadows).length ? { shadows } : {}),
    ...(lamp.lightPattern ? { lightPattern: saveLightPattern(lamp, materials) } : {}),
  }
}

/** The light pattern `lamp` wears: its material by rank, and each setting against its default
 *  (`LIGHT_PATTERN_DEFAULTS`). */
function saveLightPattern(lamp: Light, materials: Tables['materials']) {
  const { scale, fadeDistance, disabledBrightness, coneAngle } = LIGHT_PATTERN_DEFAULTS
  const at = lamp.lightPatternScale
  return {
    material: rank(materials, lamp.lightPattern!),
    ...(at.x === scale[0] && at.y === scale[1] && at.z === scale[2]
      ? {}
      : { lightPatternScale: at.toArray() }),
    ...(lamp.lightPatternFadeDistance === fadeDistance
      ? {}
      : { lightPatternFadeDistance: lamp.lightPatternFadeDistance }),
    ...(lamp.lightPatternDisabledBrightness === disabledBrightness
      ? {}
      : { lightPatternDisabledBrightness: lamp.lightPatternDisabledBrightness }),
    ...(lamp.lightPatternConeAngle === coneAngle
      ? {}
      : { lightPatternConeAngle: lamp.lightPatternConeAngle }),
  }
}

/** A mesh's shape and materials by their ranks, its sprite centre and its water body. */
function saveMesh(saved: SavedNode, mesh: Mesh, { geometries, materials }: Tables) {
  const worn = mesh.material
  saved.mesh = {
    geometry: rank(geometries, mesh.geometry),
    material: Array.isArray(worn) ? worn.map((m) => rank(materials, m)) : rank(materials, worn),
    primitive: mesh.primitive,
  }
  const center = mesh instanceof Sprite ? mesh.center : undefined
  if (center) saved.mesh.center = [center.x, center.y]
  if (mesh.waterBody) saved.mesh.waterBody = { ...mesh.waterBody }
}
